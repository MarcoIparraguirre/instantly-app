-- Private mailbox credentials, fair recurring leases, bounded lead reads.
DO $migration$
DECLARE ns text;
BEGIN
FOREACH ns IN ARRAY ARRAY['misender','misender_staging'] LOOP
  EXECUTE format($sql$
    CREATE TABLE %1$I.mailbox_consents (
      state_hash text PRIMARY KEY, session_hash text NOT NULL, workspace_id text NOT NULL REFERENCES %1$I.workspaces(id) ON DELETE CASCADE,
      provider text NOT NULL CHECK(provider IN ('google','microsoft')), verifier text NOT NULL, nonce text NOT NULL,
      expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes'
    );
    CREATE INDEX ON %1$I.mailbox_consents(expires_at);
    CREATE TABLE %1$I.mailbox_tokens (
      account_id text PRIMARY KEY REFERENCES %1$I.sender_accounts(id) ON DELETE CASCADE, workspace_id text NOT NULL,
      provider text NOT NULL, email text NOT NULL, version bigint NOT NULL DEFAULT 1,
      refresh_after timestamptz, access_cipher text NOT NULL, refresh_cipher text NOT NULL, expires_at timestamptz NOT NULL
    );
    CREATE FUNCTION %1$I.claim_mailbox_refresh(p_workspace text,p_account text,p_version bigint)
    RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
    BEGIN
      UPDATE %1$I.mailbox_tokens SET refresh_after=now()+interval '20 seconds'
      WHERE workspace_id=p_workspace AND account_id=p_account AND version=p_version
        AND expires_at<=now()+interval '1 minute' AND (refresh_after IS NULL OR refresh_after<=now());
      RETURN FOUND;
    END $fn$;
    CREATE FUNCTION %1$I.connect_mailbox(p_workspace text,p_email text,p_provider text,p_access text,p_refresh text,p_expires timestamptz)
    RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
    DECLARE mailbox text; host text;
    BEGIN
      host:=CASE p_provider WHEN 'google' THEN 'smtp.gmail.com' WHEN 'microsoft' THEN 'smtp.office365.com' END;
      IF host IS NULL OR p_email<>lower(btrim(p_email)) OR p_access NOT LIKE 'enc:v1:%%' OR p_refresh NOT LIKE 'enc:v1:%%' OR p_expires<=now() THEN RAISE EXCEPTION 'Invalid mailbox grant'; END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(p_workspace||'/'||p_email,0));
      mailbox := (SELECT id FROM %1$I.sender_accounts WHERE workspace_id=p_workspace AND lower(btrim(email))=p_email);
      IF mailbox IS NULL THEN
        mailbox:=gen_random_uuid()::text;
        INSERT INTO %1$I.sender_accounts(id,workspace_id,name,email,provider,smtp_host,smtp_port,smtp_user,smtp_pass,status,warmup_enabled,health_score)
        VALUES(mailbox,p_workspace,p_email,p_email,p_provider,host,587,p_email,'oauth-managed','active',false,0);
      ELSE
        UPDATE %1$I.sender_accounts SET provider=p_provider,smtp_host=host,smtp_port=587,smtp_user=p_email,smtp_pass='oauth-managed',updated_at=now()
        WHERE id=mailbox;
      END IF;
      INSERT INTO %1$I.mailbox_tokens AS t(account_id,workspace_id,provider,email,access_cipher,refresh_cipher,expires_at)
      VALUES(mailbox,p_workspace,p_provider,p_email,p_access,p_refresh,p_expires)
      ON CONFLICT(account_id) DO UPDATE SET version=t.version+1,refresh_after=NULL,provider=excluded.provider,email=excluded.email,
        access_cipher=excluded.access_cipher,refresh_cipher=excluded.refresh_cipher,expires_at=excluded.expires_at;
    END $fn$;
    CREATE INDEX ON %1$I.leads(workspace_id,campaign_id,last_contacted_at) WHERE last_contacted_at IS NOT NULL;
    CREATE OR REPLACE FUNCTION %1$I.reserve_delivery(p_workspace text,p_campaign text,p_lead text,p_step integer,p_sender text)
      RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE camp %1$I.campaigns; sender %1$I.sender_accounts; daily integer; start_day timestamptz; used integer;
      BEGIN
        SELECT * INTO camp FROM %1$I.campaigns WHERE id=p_campaign AND workspace_id=p_workspace FOR UPDATE;
        IF NOT FOUND OR camp.status<>'active' THEN RETURN false; END IF;
        IF NOT EXISTS(SELECT FROM %1$I.workspaces WHERE id=p_workspace AND ((subscription_status='active' AND (current_period_end IS NULL OR current_period_end>now())) OR (subscription_status='trialing' AND trial_ends_at>now()))) THEN RETURN false; END IF;
        IF NOT EXISTS(SELECT FROM %1$I.leads WHERE id=p_lead AND campaign_id=p_campaign AND workspace_id=p_workspace
          AND current_step=p_step AND status IN ('pending','opened','sent')) THEN RETURN false; END IF;
        SELECT * INTO sender FROM %1$I.sender_accounts WHERE id=p_sender AND workspace_id=p_workspace AND status='active' FOR UPDATE;
        IF NOT FOUND OR (cardinality(camp.sender_account_ids)>0 AND NOT p_sender=ANY(camp.sender_account_ids)) THEN RETURN false; END IF;
        daily:=nullif(camp.schedule->>'dailyLimit','')::integer;
        start_day:=date_trunc('day',now(),coalesce(nullif(camp.schedule->>'timezone',''),'UTC'));
        IF daily>0 AND ((SELECT count(*) FROM %1$I.dispatch_attempts WHERE campaign_id=p_campaign AND created_at>=start_day)
          + (SELECT count(*) FROM %1$I.leads l WHERE workspace_id=p_workspace AND campaign_id=p_campaign AND last_contacted_at>=start_day
             AND status IN ('sent','opened','replied','completed') AND NOT EXISTS (SELECT FROM %1$I.dispatch_attempts a
               WHERE a.campaign_id=p_campaign AND a.lead_id=l.id AND a.created_at>=start_day)))>=daily THEN RETURN false; END IF;
        used:=CASE WHEN sender.last_used_at >= date_trunc('day',now(),'UTC') THEN coalesce(sender.sent_today,0) ELSE 0 END;
        used:=greatest(used,(SELECT count(*) FROM %1$I.dispatch_attempts WHERE sender_id=p_sender AND created_at>=date_trunc('day',now(),'UTC')));
        IF used>=coalesce(sender.daily_limit,0) THEN RETURN false; END IF;
        INSERT INTO %1$I.dispatch_attempts(campaign_id,lead_id,step_number,workspace_id,sender_id)
          VALUES(p_campaign,p_lead,p_step,p_workspace,p_sender) ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN RETURN false; END IF;
        UPDATE %1$I.sender_accounts SET sent_today=used+1,last_used_at=now() WHERE id=p_sender;
        RETURN true;
      END $fn$;
    CREATE TABLE %1$I.cron_work (
      kind text NOT NULL, resource_id text NOT NULL, workspace_id text NOT NULL, due_at timestamptz NOT NULL DEFAULT now(),
      lease_id uuid, last_success timestamptz, failure_count integer NOT NULL DEFAULT 0, PRIMARY KEY(kind,resource_id)
    );
    CREATE INDEX ON %1$I.cron_work(kind,due_at,resource_id);
    CREATE FUNCTION %1$I.sync_cron_work() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
    BEGIN
      IF TG_OP='DELETE' THEN
        DELETE FROM %1$I.cron_work WHERE kind=TG_ARGV[0] AND resource_id=OLD.id; RETURN OLD;
      END IF;
      IF (TG_ARGV[0]='dispatch' AND NEW.status='active') OR (TG_ARGV[0]='inbox' AND NEW.status IN ('active','warmup','paused')) THEN
        INSERT INTO %1$I.cron_work(kind,resource_id,workspace_id) VALUES(TG_ARGV[0],NEW.id,NEW.workspace_id)
        ON CONFLICT(kind,resource_id) DO UPDATE SET workspace_id=excluded.workspace_id;
      ELSE DELETE FROM %1$I.cron_work WHERE kind=TG_ARGV[0] AND resource_id=NEW.id; END IF;
      RETURN NEW;
    END $fn$;
    CREATE TRIGGER cron_dispatch_work AFTER INSERT OR DELETE OR UPDATE OF status,workspace_id ON %1$I.campaigns
      FOR EACH ROW EXECUTE FUNCTION %1$I.sync_cron_work('dispatch');
    CREATE TRIGGER cron_inbox_work AFTER INSERT OR DELETE OR UPDATE OF status,workspace_id ON %1$I.sender_accounts
      FOR EACH ROW EXECUTE FUNCTION %1$I.sync_cron_work('inbox');
    INSERT INTO %1$I.cron_work(kind,resource_id,workspace_id)
      SELECT 'dispatch',id,workspace_id FROM %1$I.campaigns WHERE status='active' AND workspace_id IS NOT NULL
      UNION ALL SELECT 'inbox',id,workspace_id FROM %1$I.sender_accounts WHERE status IN ('active','warmup','paused') AND workspace_id IS NOT NULL;
    CREATE FUNCTION %1$I.claim_cron_work(p_kind text,p_workspace text,p_count integer)
    RETURNS TABLE(resource_id text,workspace_id text,lease_id uuid) LANGUAGE sql SET search_path=pg_catalog AS $fn$
      WITH expired AS (DELETE FROM %1$I.mailbox_consents WHERE state_hash IN (SELECT state_hash FROM %1$I.mailbox_consents WHERE expires_at<=now() ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED)),
      due AS (SELECT w.resource_id FROM %1$I.cron_work w WHERE w.kind=p_kind AND w.due_at<=now()
        AND (p_workspace IS NULL OR w.workspace_id=p_workspace) ORDER BY w.due_at,w.resource_id
        FOR UPDATE SKIP LOCKED LIMIT least(greatest(p_count,0),8))
      UPDATE %1$I.cron_work w SET lease_id=gen_random_uuid(),due_at=now()+interval '5 minutes'
      FROM due WHERE w.kind=p_kind AND w.resource_id=due.resource_id RETURNING w.resource_id,w.workspace_id,w.lease_id
    $fn$;
    CREATE FUNCTION %1$I.finish_cron_work(p_lease uuid,p_ok boolean,p_more boolean DEFAULT false) RETURNS boolean LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
    BEGIN
      UPDATE %1$I.cron_work SET due_at=now()+CASE WHEN p_ok AND p_more THEN interval '0' WHEN p_ok THEN interval '15 minutes' ELSE interval '2 minutes' END,
        last_success=CASE WHEN p_ok THEN now() ELSE last_success END,failure_count=CASE WHEN p_ok THEN 0 ELSE failure_count+1 END,
        lease_id=NULL WHERE lease_id=p_lease; RETURN FOUND;
    END $fn$;
    CREATE UNIQUE INDEX ON %1$I.cron_work(lease_id) WHERE lease_id IS NOT NULL;
    CREATE INDEX ON %1$I.leads(workspace_id,id);
    CREATE INDEX ON %1$I.leads(workspace_id,campaign_id,id);
    CREATE INDEX ON %1$I.leads(workspace_id,campaign_id,lower(split_part(email,'@',2))) WHERE status='replied';
    CREATE FUNCTION %1$I.campaign_daily_contacts(p_workspace text,p_campaign text,p_zone text)
    RETURNS bigint LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
      SELECT count(*) FROM %1$I.leads WHERE workspace_id=p_workspace AND campaign_id=p_campaign
        AND status IN ('sent','opened','replied','completed') AND last_contacted_at>=date_trunc('day',now(),p_zone)
    $fn$;
    CREATE FUNCTION %1$I.dispatch_candidates(p_workspace text,p_campaign text,p_limit integer,p_preview boolean DEFAULT false)
    RETURNS SETOF %1$I.leads LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
      SELECT l.* FROM %1$I.leads l JOIN %1$I.campaigns c ON c.id=l.campaign_id AND c.workspace_id=l.workspace_id
      WHERE l.workspace_id=p_workspace AND l.campaign_id=p_campaign AND (p_preview OR c.status='active')
        AND (l.status='pending' OR (l.status IN ('sent','opened') AND EXISTS (SELECT FROM jsonb_array_elements(c.steps) s
          WHERE (s->>'stepNumber')::int=l.current_step AND l.last_contacted_at + coalesce((s->>'waitDays')::numeric,0)*interval '1 day'<=now())))
        AND NOT EXISTS(SELECT FROM %1$I.dispatch_attempts a WHERE a.campaign_id=l.campaign_id AND a.lead_id=l.id AND a.step_number=l.current_step)
        AND (coalesce(c.options->>'stopOnDomainReply','false')<>'true' OR NOT EXISTS(SELECT FROM %1$I.leads r
          WHERE r.workspace_id=l.workspace_id AND r.campaign_id=l.campaign_id AND r.status='replied'
          AND lower(split_part(r.email,'@',2))=lower(split_part(l.email,'@',2))))
      ORDER BY l.id LIMIT least(greatest(p_limit,0),100)
    $fn$;
    CREATE INDEX ON %1$I.leads(workspace_id,lower(btrim(email)));
    CREATE FUNCTION %1$I.inbox_matches(p_workspace text,p_emails text[]) RETURNS SETOF %1$I.leads
    LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
      SELECT l.* FROM %1$I.leads l WHERE l.workspace_id=p_workspace AND lower(btrim(l.email))=ANY(p_emails)
    $fn$;
    CREATE FUNCTION %1$I.sync_reply_stats(p_workspace text,p_campaign text) RETURNS void
    LANGUAGE sql SET search_path=pg_catalog AS $fn$
      UPDATE %1$I.campaigns c SET stats=coalesce(c.stats,'{}') || jsonb_build_object(
        'sent',greatest((c.stats->>'sent')::int,s.sent),'replied',greatest((c.stats->>'replied')::int,s.replied),'bounced',greatest((c.stats->>'bounced')::int,s.bounced),
        'opened',greatest((c.stats->>'opened')::int,s.opened))
      FROM (SELECT count(*) FILTER (WHERE status<>'pending') sent,count(*) FILTER (WHERE status='replied') replied,count(*) FILTER (WHERE status='bounced') bounced,
        count(*) FILTER (WHERE status IN ('replied','opened')) opened FROM %1$I.leads WHERE workspace_id=p_workspace AND campaign_id=p_campaign) s
      WHERE c.id=p_campaign AND c.workspace_id=p_workspace
    $fn$;
    CREATE FUNCTION %1$I.lead_page(p_workspace text,p_campaign text,p_after text,p_filters jsonb,p_limit integer)
    RETURNS SETOF %1$I.leads LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
      SELECT l.* FROM %1$I.leads l WHERE l.workspace_id=p_workspace AND (p_campaign IS NULL OR l.campaign_id=p_campaign)
        AND (p_after IS NULL OR l.id>p_after)
        AND (p_filters->>'id' IS NULL OR l.id=p_filters->>'id')
        AND (p_filters->>'email' IS NULL OR lower(btrim(l.email))=lower(p_filters->>'email'))
        AND (p_filters->>'status' IS NULL OR l.status=p_filters->>'status')
        AND (p_filters->>'country' IS NULL OR l.processing_context->>'countryCode'=p_filters->>'country')
        AND (p_filters->>'source' IS NULL OR l.processing_context->>'source'=p_filters->>'source')
        AND (p_filters->>'audience' IS NULL OR l.processing_context->>'audienceType'=p_filters->>'audience')
        AND (p_filters->>'q' IS NULL OR strpos(lower(concat_ws(' ',l.email,l.first_name,l.last_name,l.company_name,
          l.processing_context,l.custom_variables)),lower(p_filters->>'q'))>0)
      ORDER BY l.id LIMIT least(greatest(p_limit,1),101)
    $fn$;
    CREATE FUNCTION %1$I.lead_facets(p_workspace text) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
      SELECT jsonb_build_object(
        'countries', ARRAY(SELECT DISTINCT processing_context->>'countryCode' AS value FROM %1$I.leads WHERE workspace_id=p_workspace
          AND processing_context->>'countryCode' IS NOT NULL ORDER BY value LIMIT 250),
        'sources', ARRAY(SELECT DISTINCT processing_context->>'source' AS value FROM %1$I.leads WHERE workspace_id=p_workspace
          AND processing_context->>'source' IS NOT NULL ORDER BY value LIMIT 100))
    $fn$;
    CREATE FUNCTION %1$I.lead_market_review(p_workspace text,p_campaign text,p_steps jsonb DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
      SELECT jsonb_build_object('count',count(*),'countries',coalesce(jsonb_agg(DISTINCT coalesce(nullif(upper(btrim(l.processing_context->>'countryCode')),''),'UNKNOWN')),'[]'))
      FROM %1$I.leads l JOIN %1$I.campaigns c ON c.workspace_id=l.workspace_id AND c.id=l.campaign_id
      WHERE l.workspace_id=p_workspace AND c.id=p_campaign AND (l.status='pending' OR (l.status IN ('sent','opened')
        AND EXISTS(SELECT FROM jsonb_array_elements(coalesce(p_steps,c.steps)) s WHERE (s->>'stepNumber')::int=l.current_step AND
          l.last_contacted_at+coalesce((s->>'waitDays')::numeric,0)*interval '1 day'<=now())))
    $fn$;
    CREATE FUNCTION %1$I.lead_overview(p_workspace text)
    RETURNS TABLE(campaign_id text,status text,quantity bigint,contacted bigint) LANGUAGE sql STABLE SET search_path=pg_catalog AS $fn$
      SELECT l.campaign_id,l.status,count(*),count(l.last_contacted_at) FROM %1$I.leads l
      WHERE l.workspace_id=p_workspace GROUP BY l.campaign_id,l.status
    $fn$;
    ALTER TABLE %1$I.mailbox_tokens ENABLE ROW LEVEL SECURITY;
    ALTER TABLE %1$I.mailbox_consents ENABLE ROW LEVEL SECURITY;
    ALTER TABLE %1$I.cron_work ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON %1$I.mailbox_tokens,%1$I.mailbox_consents,%1$I.cron_work FROM PUBLIC,anon,authenticated;
    GRANT ALL ON %1$I.mailbox_tokens,%1$I.mailbox_consents,%1$I.cron_work TO service_role;
    REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA %1$I FROM PUBLIC,anon,authenticated;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA %1$I TO service_role;
  $sql$,ns);
END LOOP;
END $migration$;
NOTIFY pgrst,'reload schema';
