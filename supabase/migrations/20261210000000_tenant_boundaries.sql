-- Both application schemas are private to the Next.js backend.
DO $migration$
DECLARE ns text; item record; name text;
BEGIN
  FOREACH ns IN ARRAY ARRAY['misender','misender_staging'] LOOP
    -- Earlier release branches recorded different billing DDL under the same 20261208 version.
    EXECUTE format('ALTER TABLE %I.user_profiles ADD COLUMN IF NOT EXISTS allowed_workspace_ids text[]',ns);
    EXECUTE format('ALTER TABLE %I.workspaces ADD COLUMN IF NOT EXISTS billing_cycle text,
      ADD COLUMN IF NOT EXISTS current_period_end timestamptz, ADD COLUMN IF NOT EXISTS billing_customer_id text',ns);
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I.billing_events(id text PRIMARY KEY,provider text NOT NULL,event_type text NOT NULL,
      workspace_id text,plan text,status text,amount numeric,currency text,payload jsonb DEFAULT ''{}'',processed_at timestamptz DEFAULT now())',ns);
    EXECUTE format('CREATE TABLE IF NOT EXISTS %I.payment_gateways(provider text PRIMARY KEY CHECK(provider IN (''mercadopago'',''lemonsqueezy'',''stripe'')),
      enabled boolean NOT NULL DEFAULT false,mode text NOT NULL DEFAULT ''test'' CHECK(mode IN (''test'',''live'')),
      credentials_encrypted jsonb NOT NULL DEFAULT ''{}'',settings jsonb NOT NULL DEFAULT ''{}'',last_tested_at timestamptz,
      last_test_status text CHECK(last_test_status IN (''ok'',''error'')),last_test_message text,updated_by text,
      created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now())',ns);
    EXECUTE format('ALTER TABLE %I.payment_gateways ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('ALTER TABLE %I.billing_events ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('CREATE TABLE %I.multichannel_tasks (
      id text PRIMARY KEY, workspace_id text NOT NULL, campaign_id text NOT NULL, lead_id text NOT NULL,
      lead_email text, lead_name text, company_name text, channel text NOT NULL, action_url text,
      script text, status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz, notes text)', ns);
    EXECUTE format('CREATE INDEX ON %I.multichannel_tasks(workspace_id,campaign_id,created_at DESC)', ns);
    EXECUTE format('CREATE TABLE %I.billing_quotes (id uuid PRIMARY KEY, workspace_id text NOT NULL, plan text NOT NULL, cycle text NOT NULL,
      amount numeric NOT NULL CHECK(amount>0), currency text NOT NULL, created_at timestamptz NOT NULL DEFAULT now())',ns);
    EXECUTE format('ALTER TABLE %I.billing_quotes ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('CREATE TABLE %I.dispatch_attempts (
      campaign_id text NOT NULL, lead_id text NOT NULL, step_number integer NOT NULL, workspace_id text NOT NULL, sender_id text NOT NULL, state text NOT NULL DEFAULT ''reserved'',
      created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (campaign_id,lead_id,step_number))',ns);
    EXECUTE format('CREATE UNIQUE INDEX ON %I.campaigns(workspace_id,id)',ns);
    EXECUTE format('ALTER TABLE %1$I.leads ADD CONSTRAINT leads_tenant_campaign_fk
      FOREIGN KEY(workspace_id,campaign_id) REFERENCES %1$I.campaigns(workspace_id,id) ON DELETE CASCADE NOT VALID',ns);
    EXECUTE format('CREATE INDEX ON %I.leads(workspace_id,campaign_id,status,id)',ns);
    EXECUTE format('CREATE INDEX ON %I.blocklist(workspace_id,value)',ns);
    EXECUTE format('CREATE UNIQUE INDEX ON %I.api_keys(key_hash)',ns);
    EXECUTE format('CREATE FUNCTION %I.guard_workspace() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $fn$
      BEGIN IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN RAISE EXCEPTION ''Workspace ownership is immutable''; END IF; RETURN NEW; END $fn$',ns);
    FOREACH name IN ARRAY ARRAY['sender_accounts','leads','campaigns','webhooks','deals','automation_rules','multichannel_tasks'] LOOP
      EXECUTE format('CREATE TRIGGER guard_workspace BEFORE UPDATE ON %1$I.%2$I FOR EACH ROW EXECUTE FUNCTION %1$I.guard_workspace()', ns,name);
    END LOOP;
    EXECUTE format('CREATE FUNCTION %1$I.apply_billing_event(p_event jsonb,p_patch jsonb) RETURNS void
      LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE target text := p_event->>''workspaceId''; agency text;
      BEGIN
        SELECT agency_id INTO STRICT agency FROM %1$I.workspaces WHERE id=target FOR UPDATE;
        INSERT INTO %1$I.billing_events(id,provider,event_type,workspace_id,plan,status,amount,currency,payload)
        VALUES(p_event->>''id'',p_event->>''provider'',p_event->>''eventType'',target,p_event->>''plan'',
          p_event->>''status'',(p_event->>''amount'')::numeric,p_event->>''currency'',coalesce(p_event->''payload'',''{}''::jsonb))
        ON CONFLICT(id) DO NOTHING;
        IF NOT FOUND THEN RETURN; END IF;
        UPDATE %1$I.workspaces SET
          plan=coalesce(p_patch->>''plan'',plan),subscription_status=coalesce(p_patch->>''subscriptionStatus'',subscription_status),
          max_accounts=coalesce((p_patch->>''maxAccounts'')::int,max_accounts), max_leads=coalesce((p_patch->>''maxLeads'')::int,max_leads),
          credits=coalesce((p_patch->>''credits'')::int,credits),billing_provider=coalesce(p_patch->>''billingProvider'',billing_provider),
          billing_cycle=coalesce(p_patch->>''billingCycle'',billing_cycle),current_period_end=coalesce((p_patch->>''currentPeriodEnd'')::timestamptz,current_period_end),
          billing_customer_id=CASE WHEN id=target THEN coalesce(p_patch->>''billingCustomerId'',billing_customer_id) ELSE billing_customer_id END,
          billing_subscription_id=CASE WHEN id=target THEN coalesce(p_patch->>''billingSubscriptionId'',billing_subscription_id) ELSE billing_subscription_id END,updated_at=now()
        WHERE id=target OR (agency IS NOT NULL AND agency_id=agency AND (p_patch ? ''plan'' OR p_patch ? ''subscriptionStatus''));
      END $fn$',ns);
    -- Pre-existing duplicates must be reconciled before upgrading. Never choose a survivor automatically.
    EXECUTE format('CREATE UNIQUE INDEX ON %I.leads(workspace_id,campaign_id,lower(btrim(email)))',ns);
    EXECUTE format('CREATE FUNCTION %1$I.erase_contact(p_workspace text,p_email text,p_lead text,p_hash text) RETURNS jsonb
      LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE n_leads integer; n_threads integer; n_deals integer;
      BEGIN
        DELETE FROM %1$I.email_threads WHERE workspace_id=p_workspace AND (lower(btrim(lead_email))=p_email OR lead_id=p_lead);
        GET DIAGNOSTICS n_threads=ROW_COUNT;
        DELETE FROM %1$I.deals WHERE workspace_id=p_workspace AND (lower(btrim(contact_email))=p_email OR lead_id=p_lead);
        GET DIAGNOSTICS n_deals=ROW_COUNT;
        DELETE FROM %1$I.multichannel_tasks WHERE workspace_id=p_workspace AND (lower(btrim(lead_email))=p_email OR lead_id=p_lead);
        DELETE FROM %1$I.leads WHERE workspace_id=p_workspace AND (lower(btrim(email))=p_email OR id=p_lead);
        GET DIAGNOSTICS n_leads=ROW_COUNT;
        IF p_email IS NOT NULL THEN
          DELETE FROM %1$I.blocklist WHERE workspace_id=p_workspace AND lower(btrim(value))=p_email;
          INSERT INTO %1$I.blocklist(id,workspace_id,type,value,reason) VALUES(''gdpr-'' || md5(p_workspace || chr(31) || p_hash),p_workspace,''email'',p_hash,''unsubscribed'') ON CONFLICT (id) DO NOTHING;
        END IF;
        RETURN jsonb_build_object(''leads'',n_leads,''threads'',n_threads,''deals'',n_deals);
      END $fn$',ns);
    FOREACH name IN ARRAY ARRAY['sender_accounts','campaigns','leads','deals','webhooks','automation_rules','multichannel_tasks'] LOOP
      EXECUTE format('ALTER TABLE %1$I.%2$I ADD CONSTRAINT workspace_exists FOREIGN KEY(workspace_id) REFERENCES %1$I.workspaces(id) ON DELETE RESTRICT NOT VALID',ns,name);
    END LOOP;
    EXECUTE format('CREATE INDEX ON %I.dispatch_attempts(campaign_id,created_at)',ns);
    EXECUTE format('CREATE INDEX ON %I.dispatch_attempts(sender_id,created_at)',ns);
    EXECUTE format('ALTER TABLE %I.sender_accounts ADD COLUMN warmup_day date',ns);
    EXECUTE format('CREATE FUNCTION %1$I.reset_warmup_day() RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $fn$
      UPDATE %1$I.sender_accounts SET warmup_today=0,warmup_day=(now() AT TIME ZONE ''UTC'')::date
      WHERE warmup_day IS DISTINCT FROM (now() AT TIME ZONE ''UTC'')::date $fn$',ns);
    EXECUTE format('CREATE FUNCTION %1$I.reserve_delivery(p_workspace text,p_campaign text,p_lead text,p_step integer,p_sender text)
      RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE camp %1$I.campaigns; sender %1$I.sender_accounts; daily integer; start_day timestamptz; used integer;
      BEGIN
        SELECT * INTO camp FROM %1$I.campaigns WHERE id=p_campaign AND workspace_id=p_workspace FOR UPDATE;
        IF NOT FOUND OR camp.status<>''active'' THEN RETURN false; END IF;
        IF NOT EXISTS(SELECT FROM %1$I.workspaces WHERE id=p_workspace AND ((subscription_status=''active'' AND (current_period_end IS NULL OR current_period_end>now())) OR (subscription_status=''trialing'' AND trial_ends_at>now()))) THEN RETURN false; END IF;
        IF NOT EXISTS(SELECT FROM %1$I.leads WHERE id=p_lead AND campaign_id=p_campaign AND workspace_id=p_workspace
          AND current_step=p_step AND status IN (''pending'',''opened'',''sent'')) THEN RETURN false; END IF;
        SELECT * INTO sender FROM %1$I.sender_accounts WHERE id=p_sender AND workspace_id=p_workspace AND status=''active'' FOR UPDATE;
        IF NOT FOUND OR (cardinality(camp.sender_account_ids)>0 AND NOT p_sender=ANY(camp.sender_account_ids)) THEN RETURN false; END IF;
        daily:=nullif(camp.schedule->>''dailyLimit'','''')::integer;
        start_day:=date_trunc(''day'',now(),coalesce(nullif(camp.schedule->>''timezone'',''''),''UTC''));
        IF daily>0 AND (SELECT count(*) FROM %1$I.dispatch_attempts WHERE campaign_id=p_campaign AND created_at>=start_day)>=daily THEN RETURN false; END IF;
        used:=CASE WHEN sender.last_used_at >= date_trunc(''day'',now(),''UTC'') THEN coalesce(sender.sent_today,0) ELSE 0 END;
        used:=greatest(used,(SELECT count(*) FROM %1$I.dispatch_attempts WHERE sender_id=p_sender AND created_at>=date_trunc(''day'',now(),''UTC'')));
        IF used>=coalesce(sender.daily_limit,0) THEN RETURN false; END IF;
        INSERT INTO %1$I.dispatch_attempts(campaign_id,lead_id,step_number,workspace_id,sender_id)
          VALUES(p_campaign,p_lead,p_step,p_workspace,p_sender) ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN RETURN false; END IF;
        UPDATE %1$I.sender_accounts SET sent_today=used+1,last_used_at=now() WHERE id=p_sender;
        RETURN true;
      END $fn$',ns);
    EXECUTE format('CREATE FUNCTION %1$I.finish_delivery(p_campaign text,p_lead text,p_step integer,p_status text,p_next integer,p_label text)
      RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE sid text; metric text;
      BEGIN
        IF p_status NOT IN (''bounced'',''completed'',''sent'') THEN RAISE EXCEPTION ''Invalid outcome''; END IF;
        UPDATE %1$I.dispatch_attempts SET state=p_status WHERE campaign_id=p_campaign AND lead_id=p_lead AND step_number=p_step AND state=''reserved'' RETURNING sender_id INTO sid;
        IF NOT FOUND THEN RETURN; END IF;
        UPDATE %1$I.leads SET status=p_status,current_step=p_next,last_contacted_at=now(),updated_at=now(),
          custom_variables=CASE WHEN custom_variables ? ''ESTADO'' THEN jsonb_set(custom_variables,''{ESTADO}'',to_jsonb(p_label))
            WHEN custom_variables ? ''Estado'' THEN jsonb_set(custom_variables,''{Estado}'',to_jsonb(p_label)) ELSE custom_variables END
          WHERE id=p_lead AND current_step=p_step AND status IN (''pending'',''sent'',''opened'');
        metric:=CASE WHEN p_status=''bounced'' THEN ''bounced'' ELSE ''sent'' END;
        UPDATE %1$I.campaigns SET stats=jsonb_set(coalesce(stats,''{}''),ARRAY[metric],to_jsonb(coalesce((stats->>metric)::integer,0)+1)) WHERE id=p_campaign;
        UPDATE %1$I.sender_accounts SET total_sent=coalesce(total_sent,0)+CASE WHEN metric=''sent'' THEN 1 ELSE 0 END,
          bounce_count=coalesce(bounce_count,0)+CASE WHEN metric=''bounced'' THEN 1 ELSE 0 END WHERE id=sid;
      END $fn$',ns);
    EXECUTE format('CREATE TABLE %I.inbox_cursors(workspace_id text NOT NULL, account_id text NOT NULL, validity text NOT NULL,
      last_uid bigint NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(workspace_id,account_id,validity))',ns);
    EXECUTE format('ALTER TABLE %I.inbox_cursors ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('CREATE FUNCTION %1$I.advance_inbox_cursor(p_workspace text,p_account text,p_validity text,p_uid bigint)
      RETURNS void LANGUAGE sql SET search_path=pg_catalog AS $fn$
      INSERT INTO %1$I.inbox_cursors AS c(workspace_id,account_id,validity,last_uid) VALUES(p_workspace,p_account,p_validity,p_uid)
      ON CONFLICT(workspace_id,account_id,validity) DO UPDATE SET last_uid=greatest(c.last_uid,excluded.last_uid),updated_at=now() $fn$',ns);
    EXECUTE format('CREATE FUNCTION %1$I.merge_thread_messages() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      BEGIN
        IF NEW.workspace_id IS DISTINCT FROM OLD.workspace_id THEN RAISE EXCEPTION ''Thread ownership mismatch''; END IF;
        SELECT coalesce(jsonb_agg(entry ORDER BY entry->>''timestamp'',entry->>''id''),''[]''::jsonb) INTO NEW.messages
          FROM (SELECT DISTINCT ON (msg->>''id'') msg AS entry FROM jsonb_array_elements(coalesce(OLD.messages,''[]'') || coalesce(NEW.messages,''[]'')) WITH ORDINALITY t(msg,n)
          ORDER BY msg->>''id'',n DESC) merged;
        RETURN NEW;
      END $fn$',ns);
    EXECUTE format('CREATE TRIGGER merge_messages BEFORE UPDATE ON %1$I.email_threads FOR EACH ROW EXECUTE FUNCTION %1$I.merge_thread_messages()',ns);
    EXECUTE format('CREATE TABLE %I.tracking_receipts(campaign_id text,lead_id text,kind text,
      created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(campaign_id,lead_id,kind))',ns);
    EXECUTE format('ALTER TABLE %I.tracking_receipts ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('CREATE FUNCTION %1$I.track_contact(p_campaign text,p_lead text,p_click boolean) RETURNS boolean
      LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE first_open integer; first_click integer:=0;
      BEGIN
        IF NOT EXISTS(SELECT FROM %1$I.leads WHERE id=p_lead AND campaign_id=p_campaign AND status IN (''sent'',''opened'',''completed'',''replied'')) THEN RETURN false; END IF;
        INSERT INTO %1$I.tracking_receipts VALUES(p_campaign,p_lead,''opened'',now()) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS first_open=ROW_COUNT;
        IF p_click THEN
          INSERT INTO %1$I.tracking_receipts VALUES(p_campaign,p_lead,''clicked'',now()) ON CONFLICT DO NOTHING;
          GET DIAGNOSTICS first_click=ROW_COUNT;
        END IF;
        IF first_open+first_click>0 THEN
          UPDATE %1$I.leads SET status=''opened'',custom_variables=CASE WHEN custom_variables ? ''ESTADO''
            THEN jsonb_set(custom_variables,''{ESTADO}'',''"Abierto"'') ELSE custom_variables END WHERE id=p_lead AND status=''sent'';
          UPDATE %1$I.campaigns SET stats=coalesce(stats,''{}'') || jsonb_build_object(
            ''opened'', coalesce((stats->>''opened'')::integer,0)+first_open,
            ''opportunities'',coalesce((stats->>''opportunities'')::integer,0)+first_click) WHERE id=p_campaign;
        END IF;
        RETURN CASE WHEN p_click THEN first_click>0 ELSE first_open>0 END;
      END $fn$',ns);
    EXECUTE format('CREATE FUNCTION %1$I.check_resource_quota() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE ws %1$I.workspaces; scope text; cap integer; actual bigint;
      BEGIN
        FOR scope IN SELECT DISTINCT workspace_id FROM inserted ORDER BY workspace_id LOOP
          SELECT * INTO STRICT ws FROM %1$I.workspaces WHERE id=scope FOR UPDATE;
          IF NOT coalesce((ws.subscription_status=''active'' AND (ws.current_period_end IS NULL OR ws.current_period_end>now()))
            OR (ws.subscription_status=''trialing'' AND ws.trial_ends_at>now()),false) THEN RAISE EXCEPTION ''Inactive subscription''; END IF;
          IF TG_TABLE_NAME=''leads'' THEN
            cap:=CASE WHEN ws.subscription_status=''trialing'' THEN least(ws.max_leads,150) ELSE ws.max_leads END;
            SELECT count(*) INTO actual FROM %1$I.leads WHERE workspace_id=scope;
          ELSE
            cap:=CASE WHEN ws.subscription_status=''trialing'' THEN least(ws.max_accounts,2) ELSE ws.max_accounts END;
            SELECT count(*) INTO actual FROM %1$I.sender_accounts WHERE workspace_id=scope;
          END IF;
          IF cap IS NULL OR actual>cap THEN RAISE EXCEPTION ''Workspace quota exceeded''; END IF;
        END LOOP;
        RETURN NULL;
      END $fn$',ns);
    FOREACH name IN ARRAY ARRAY['leads','sender_accounts'] LOOP
      EXECUTE format('CREATE TRIGGER enforce_quota AFTER INSERT ON %1$I.%2$I REFERENCING NEW TABLE AS inserted FOR EACH STATEMENT EXECUTE FUNCTION %1$I.check_resource_quota()',ns,name);
    END LOOP;
    EXECUTE format('CREATE FUNCTION %1$I.consume_credits(p_workspace text, p_amount integer, p_cap integer) RETURNS integer
      LANGUAGE sql SET search_path = pg_catalog AS $fn$
        UPDATE %1$I.workspaces SET credits = least(credits,p_cap)-p_amount, updated_at=now()
        WHERE id=p_workspace AND p_amount>0 AND least(credits,p_cap)>=p_amount
        AND ((subscription_status=''active'' AND (current_period_end IS NULL OR current_period_end>now())) OR (subscription_status=''trialing'' AND trial_ends_at>now())) RETURNING credits $fn$',ns);
    EXECUTE format('CREATE FUNCTION %1$I.take_rate_limit(p_key text,p_bucket text,p_window_ms integer) RETURNS TABLE(hits integer,until_at timestamptz)
      LANGUAGE sql SET search_path = pg_catalog AS $fn$
        INSERT INTO %1$I.rate_limits AS r (key,bucket,count,reset_at,updated_at)
        VALUES(p_key,p_bucket,1,now()+greatest(1,p_window_ms)*interval ''1 millisecond'',now())
        ON CONFLICT(key) DO UPDATE SET count=CASE WHEN r.reset_at<=now() THEN 1 ELSE r.count+1 END,
        reset_at=CASE WHEN r.reset_at<=now() THEN excluded.reset_at ELSE r.reset_at END, updated_at=now()
        RETURNING r.count,r.reset_at $fn$',ns);
    EXECUTE format('ALTER TABLE %I.dispatch_attempts ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('ALTER TABLE %I.multichannel_tasks ENABLE ROW LEVEL SECURITY',ns);
    FOR item IN SELECT tablename,policyname FROM pg_policies WHERE schemaname=ns AND roles && ARRAY['public','anon','authenticated']::name[] LOOP
      EXECUTE format('DROP POLICY %I ON %I.%I',item.policyname,ns,item.tablename);
    END LOOP;
    EXECUTE format('REVOKE ALL ON SCHEMA %I FROM PUBLIC,anon,authenticated',ns);
    EXECUTE format('GRANT USAGE ON SCHEMA %I TO service_role',ns);
    FOREACH name IN ARRAY ARRAY['TABLES','SEQUENCES','ROUTINES'] LOOP
      EXECUTE format('REVOKE ALL ON ALL %s IN SCHEMA %I FROM PUBLIC,anon,authenticated',name,ns);
      EXECUTE format('GRANT ALL ON ALL %s IN SCHEMA %I TO service_role',name,ns);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I REVOKE ALL ON %s FROM PUBLIC,anon,authenticated',ns,name);
      EXECUTE format('ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA %I GRANT ALL ON %s TO service_role',ns,name);
    END LOOP;
    EXECUTE format('UPDATE %I.user_profiles SET access_code=NULL WHERE id=''admin-default'' AND access_code NOT LIKE ''scrypt%%''',ns);
    EXECUTE format('UPDATE %I.user_sessions SET revoked_at=now(),revoke_reason=''tenant_boundary_upgrade'' WHERE revoked_at IS NULL',ns);
  END LOOP;
END
$migration$;
NOTIFY pgrst,'reload schema';
