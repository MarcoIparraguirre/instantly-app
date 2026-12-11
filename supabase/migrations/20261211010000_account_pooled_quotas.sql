-- Account-pooled quotas for sender accounts, leads, verification credits, and sibling billing sync.
DO $migration$
DECLARE ns text;
BEGIN
  FOREACH ns IN ARRAY ARRAY['misender','misender_staging'] LOOP
    EXECUTE format('CREATE OR REPLACE FUNCTION %1$I.check_resource_quota() RETURNS trigger
      LANGUAGE plpgsql SET search_path = pg_catalog AS $fn$
      DECLARE
        ws %1$I.workspaces;
        auth_ws %1$I.workspaces;
        scope text;
        sibling_ids text[];
        cap integer;
        actual bigint;
      BEGIN
        FOR scope IN SELECT DISTINCT workspace_id FROM inserted ORDER BY workspace_id LOOP
          SELECT * INTO STRICT ws FROM %1$I.workspaces WHERE id = scope;
          IF ws.agency_id IS NOT NULL THEN
            SELECT array_agg(id ORDER BY id) INTO sibling_ids
              FROM (SELECT id FROM %1$I.workspaces WHERE agency_id = ws.agency_id ORDER BY id FOR UPDATE) locked;
          ELSIF ws.owner_id IS NOT NULL THEN
            SELECT array_agg(id ORDER BY id) INTO sibling_ids
              FROM (SELECT id FROM %1$I.workspaces WHERE owner_id = ws.owner_id ORDER BY id FOR UPDATE) locked;
          ELSE
            SELECT array_agg(id) INTO sibling_ids
              FROM (SELECT id FROM %1$I.workspaces WHERE id = scope FOR UPDATE) locked;
          END IF;

          SELECT * INTO STRICT auth_ws FROM %1$I.workspaces
            WHERE id = ANY(sibling_ids)
            ORDER BY (CASE WHEN subscription_status = ''active'' THEN 1 ELSE 0 END) DESC,
              (CASE plan WHEN ''agency'' THEN 3 WHEN ''growth'' THEN 2 ELSE 1 END) DESC,
              id ASC
            LIMIT 1;

          IF NOT coalesce((auth_ws.subscription_status = ''active'' AND (auth_ws.current_period_end IS NULL OR auth_ws.current_period_end > now()))
            OR (auth_ws.subscription_status = ''trialing'' AND auth_ws.trial_ends_at > now()), false) THEN
            RAISE EXCEPTION ''Inactive subscription'';
          END IF;

          IF TG_TABLE_NAME = ''leads'' THEN
            cap := CASE WHEN auth_ws.subscription_status = ''trialing'' THEN least(auth_ws.max_leads, 200) ELSE auth_ws.max_leads END;
            SELECT count(*) INTO actual FROM %1$I.leads WHERE workspace_id = ANY(sibling_ids);
          ELSE
            cap := CASE WHEN auth_ws.subscription_status = ''trialing'' THEN least(auth_ws.max_accounts, 2) ELSE auth_ws.max_accounts END;
            SELECT count(*) INTO actual FROM %1$I.sender_accounts WHERE workspace_id = ANY(sibling_ids);
          END IF;

          IF cap IS NULL OR actual > cap THEN
            RAISE EXCEPTION ''Workspace quota exceeded'';
          END IF;
        END LOOP;
        RETURN NULL;
      END $fn$', ns);

    EXECUTE format('CREATE OR REPLACE FUNCTION %1$I.consume_credits(p_workspace text, p_amount integer, p_cap integer) RETURNS integer
      LANGUAGE plpgsql SET search_path = pg_catalog AS $fn$
      DECLARE
        ws %1$I.workspaces;
        auth_ws %1$I.workspaces;
        sibling_ids text[];
        shared_balance integer;
        next_balance integer;
      BEGIN
        IF p_amount IS NULL OR p_amount <= 0 THEN
          RETURN NULL;
        END IF;

        SELECT * INTO ws FROM %1$I.workspaces WHERE id = p_workspace;
        IF NOT FOUND THEN
          RETURN NULL;
        END IF;

        IF ws.agency_id IS NOT NULL THEN
          SELECT array_agg(id ORDER BY id) INTO sibling_ids
            FROM (SELECT id FROM %1$I.workspaces WHERE agency_id = ws.agency_id ORDER BY id FOR UPDATE) locked;
        ELSIF ws.owner_id IS NOT NULL THEN
          SELECT array_agg(id ORDER BY id) INTO sibling_ids
            FROM (SELECT id FROM %1$I.workspaces WHERE owner_id = ws.owner_id ORDER BY id FOR UPDATE) locked;
        ELSE
          SELECT array_agg(id) INTO sibling_ids
            FROM (SELECT id FROM %1$I.workspaces WHERE id = p_workspace FOR UPDATE) locked;
        END IF;

        SELECT * INTO STRICT auth_ws FROM %1$I.workspaces
          WHERE id = ANY(sibling_ids)
          ORDER BY (CASE WHEN subscription_status = ''active'' THEN 1 ELSE 0 END) DESC,
            (CASE plan WHEN ''agency'' THEN 3 WHEN ''growth'' THEN 2 ELSE 1 END) DESC,
            id ASC
          LIMIT 1;

        IF NOT coalesce((auth_ws.subscription_status = ''active'' AND (auth_ws.current_period_end IS NULL OR auth_ws.current_period_end > now()))
          OR (auth_ws.subscription_status = ''trialing'' AND auth_ws.trial_ends_at > now()), false) THEN
          RETURN NULL;
        END IF;

        SELECT least(min(credits), p_cap) INTO shared_balance
          FROM %1$I.workspaces
          WHERE id = ANY(sibling_ids);

        IF shared_balance IS NULL OR shared_balance < p_amount THEN
          RETURN NULL;
        END IF;

        next_balance := shared_balance - p_amount;
        UPDATE %1$I.workspaces SET credits = next_balance, updated_at = now() WHERE id = ANY(sibling_ids);
        RETURN next_balance;
      END $fn$', ns);

    EXECUTE format('CREATE OR REPLACE FUNCTION %1$I.apply_billing_event(p_event jsonb, p_patch jsonb) RETURNS void
      LANGUAGE plpgsql SET search_path = pg_catalog AS $fn$
      DECLARE
        target text := p_event->>''workspaceId'';
        agency text;
        owner text;
        sibling_ids text[];
      BEGIN
        SELECT agency_id, owner_id INTO STRICT agency, owner FROM %1$I.workspaces WHERE id = target;
        IF agency IS NOT NULL THEN
          SELECT array_agg(id ORDER BY id) INTO sibling_ids
            FROM (SELECT id FROM %1$I.workspaces WHERE agency_id = agency OR id = target ORDER BY id FOR UPDATE) locked;
        ELSIF owner IS NOT NULL THEN
          SELECT array_agg(id ORDER BY id) INTO sibling_ids
            FROM (SELECT id FROM %1$I.workspaces WHERE owner_id = owner OR id = target ORDER BY id FOR UPDATE) locked;
        ELSE
          SELECT array_agg(id) INTO sibling_ids
            FROM (SELECT id FROM %1$I.workspaces WHERE id = target FOR UPDATE) locked;
        END IF;

        INSERT INTO %1$I.billing_events(id,provider,event_type,workspace_id,plan,status,amount,currency,payload)
        VALUES(p_event->>''id'',p_event->>''provider'',p_event->>''eventType'',target,p_event->>''plan'',
          p_event->>''status'',(p_event->>''amount'')::numeric,p_event->>''currency'',coalesce(p_event->''payload'',''{}''::jsonb))
        ON CONFLICT(id) DO NOTHING;
        IF NOT FOUND THEN RETURN; END IF;

        UPDATE %1$I.workspaces SET
          plan = coalesce(p_patch->>''plan'', plan),
          subscription_status = coalesce(p_patch->>''subscriptionStatus'', subscription_status),
          max_accounts = coalesce((p_patch->>''maxAccounts'')::int, max_accounts),
          max_leads = coalesce((p_patch->>''maxLeads'')::int, max_leads),
          credits = coalesce((p_patch->>''credits'')::int, credits),
          billing_provider = coalesce(p_patch->>''billingProvider'', billing_provider),
          billing_cycle = coalesce(p_patch->>''billingCycle'', billing_cycle),
          current_period_end = coalesce((p_patch->>''currentPeriodEnd'')::timestamptz, current_period_end),
          billing_customer_id = CASE WHEN id = target THEN coalesce(p_patch->>''billingCustomerId'', billing_customer_id) ELSE billing_customer_id END,
          billing_subscription_id = CASE WHEN id = target THEN coalesce(p_patch->>''billingSubscriptionId'', billing_subscription_id) ELSE billing_subscription_id END,
          updated_at = now()
        WHERE id = target
          OR (id = ANY(sibling_ids) AND (p_patch ? ''plan'' OR p_patch ? ''subscriptionStatus''));
      END $fn$', ns);

    EXECUTE format('REVOKE ALL ON FUNCTION %1$I.check_resource_quota(), %1$I.consume_credits(text,integer,integer), %1$I.apply_billing_event(jsonb,jsonb) FROM PUBLIC, anon, authenticated', ns);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %1$I.consume_credits(text,integer,integer), %1$I.apply_billing_event(jsonb,jsonb) TO service_role', ns);
  END LOOP;
END
$migration$;
NOTIFY pgrst, 'reload schema';
