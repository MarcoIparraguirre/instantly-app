-- Immutable observations, separate from mutable lead states and legacy campaign counters.
DO $migration$
DECLARE ns text;
BEGIN
  PERFORM set_config('lock_timeout','5s',true);
  PERFORM set_config('statement_timeout','120s',true);
  FOREACH ns IN ARRAY ARRAY['misender','misender_staging'] LOOP
    -- Keep the backfill and installation of capture triggers in one consistent window.
    EXECUTE format('LOCK TABLE %1$I.leads,%1$I.dispatch_attempts,%1$I.tracking_receipts IN SHARE ROW EXCLUSIVE MODE',ns);
    EXECUTE format('CREATE UNIQUE INDEX ON %I.leads(workspace_id,campaign_id,id)',ns);
    EXECUTE format('CREATE TABLE %1$I.analytics_events (
      campaign_id text NOT NULL, lead_id text NOT NULL, workspace_id text NOT NULL,
      kind text NOT NULL CHECK(kind IN (''sent'',''opened'',''clicked'',''replied'',''bounced'',''unsubscribed'')),
      event_key text NOT NULL CHECK(kind=''sent'' OR event_key=''unique''), occurred_at timestamptz, recorded_at timestamptz NOT NULL DEFAULT now(),
      legacy boolean NOT NULL DEFAULT false,
      PRIMARY KEY(campaign_id,lead_id,kind,event_key),
      FOREIGN KEY(workspace_id,campaign_id,lead_id) REFERENCES %1$I.leads(workspace_id,campaign_id,id) ON DELETE CASCADE,
      FOREIGN KEY(workspace_id,campaign_id) REFERENCES %1$I.campaigns(workspace_id,id) ON DELETE CASCADE
    )',ns);
    EXECUTE format('CREATE INDEX ON %I.analytics_events(workspace_id,occurred_at,campaign_id)',ns);
    EXECUTE format('ALTER TABLE %I.analytics_events ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('CREATE TABLE %I.analytics_coverage(id boolean PRIMARY KEY DEFAULT true CHECK(id), started_at timestamptz NOT NULL DEFAULT now())',ns);
    EXECUTE format('ALTER TABLE %I.analytics_coverage ENABLE ROW LEVEL SECURITY',ns);
    EXECUTE format('INSERT INTO %I.analytics_coverage DEFAULT VALUES',ns);

    -- Reservation time is only an approximation for old accepted deliveries. Mark it explicitly.
    EXECUTE format('INSERT INTO %1$I.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at,legacy)
      SELECT d.campaign_id,d.lead_id,d.workspace_id,CASE WHEN d.state=''bounced'' THEN ''bounced'' ELSE ''sent'' END,
        CASE WHEN d.state=''bounced'' THEN ''unique'' ELSE d.step_number::text END,d.created_at,true
      FROM %1$I.dispatch_attempts d JOIN %1$I.leads l ON l.id=d.lead_id AND l.campaign_id=d.campaign_id AND l.workspace_id=d.workspace_id
      WHERE d.state IN (''sent'',''completed'',''bounced'') ORDER BY d.created_at ON CONFLICT DO NOTHING',ns);
    EXECUTE format('INSERT INTO %1$I.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at,legacy)
      SELECT r.campaign_id,r.lead_id,l.workspace_id,r.kind,''unique'',r.created_at,true
      FROM %1$I.tracking_receipts r JOIN %1$I.leads l ON l.id=r.lead_id AND l.campaign_id=r.campaign_id
      WHERE r.kind IN (''opened'',''clicked'') ON CONFLICT DO NOTHING',ns);
    -- Never fabricate dates for old replies, opt-outs or undated bounces.
    EXECUTE format('INSERT INTO %1$I.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at,legacy)
      SELECT campaign_id,id,workspace_id,status,''unique'',NULL,true FROM %1$I.leads
      WHERE status IN (''replied'',''bounced'',''unsubscribed'') ON CONFLICT DO NOTHING',ns);

    EXECUTE format('CREATE FUNCTION %1$I.capture_analytics() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      BEGIN
        IF TG_TABLE_NAME=''dispatch_attempts'' THEN
          IF NEW.state IN (''sent'',''completed'') AND OLD.state=''reserved'' THEN
            INSERT INTO %1$I.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at)
            VALUES(NEW.campaign_id,NEW.lead_id,NEW.workspace_id,''sent'',NEW.step_number::text,clock_timestamp()) ON CONFLICT DO NOTHING;
          END IF;
        ELSIF TG_TABLE_NAME=''leads'' THEN
          IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN (''replied'',''bounced'',''unsubscribed'') THEN
            INSERT INTO %1$I.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at)
            VALUES(NEW.campaign_id,NEW.id,NEW.workspace_id,NEW.status,''unique'',clock_timestamp()) ON CONFLICT DO NOTHING;
          END IF;
        ELSE
          INSERT INTO %1$I.analytics_events(campaign_id,lead_id,workspace_id,kind,event_key,occurred_at)
          SELECT NEW.campaign_id,NEW.lead_id,l.workspace_id,NEW.kind,''unique'',NEW.created_at FROM %1$I.leads l
          WHERE l.id=NEW.lead_id AND l.campaign_id=NEW.campaign_id ON CONFLICT DO NOTHING;
        END IF;
        RETURN NEW;
      END $fn$',ns);
    EXECUTE format('CREATE TRIGGER analytics_delivery AFTER UPDATE OF state ON %1$I.dispatch_attempts FOR EACH ROW EXECUTE FUNCTION %1$I.capture_analytics()',ns);
    EXECUTE format('CREATE TRIGGER analytics_status AFTER UPDATE OF status ON %1$I.leads FOR EACH ROW EXECUTE FUNCTION %1$I.capture_analytics()',ns);
    EXECUTE format('CREATE TRIGGER analytics_tracking AFTER INSERT ON %1$I.tracking_receipts FOR EACH ROW EXECUTE FUNCTION %1$I.capture_analytics()',ns);

    -- A click is not a pixel load or a qualified sales opportunity.
    EXECUTE format('CREATE OR REPLACE FUNCTION %1$I.track_contact(p_campaign text,p_lead text,p_click boolean) RETURNS boolean
      LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
      DECLARE added integer; metric text:=CASE WHEN p_click THEN ''clicked'' ELSE ''opened'' END;
      BEGIN
        IF NOT EXISTS(SELECT FROM %1$I.leads WHERE id=p_lead AND campaign_id=p_campaign AND status IN (''sent'',''opened'',''completed'',''replied'')) THEN RETURN false; END IF;
        INSERT INTO %1$I.tracking_receipts VALUES(p_campaign,p_lead,metric,clock_timestamp()) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS added=ROW_COUNT;
        IF added>0 THEN
          IF NOT p_click THEN UPDATE %1$I.leads SET status=''opened'' WHERE id=p_lead AND status=''sent''; END IF;
          UPDATE %1$I.campaigns SET stats=jsonb_set(coalesce(stats,''{}''),ARRAY[metric],to_jsonb(coalesce((stats->>metric)::integer,0)+1)) WHERE id=p_campaign;
        END IF;
        RETURN added>0;
      END $fn$',ns);

    -- Aggregate in PostgreSQL: no API row-limit truncation, no browser access to raw contacts.
    EXECUTE format('CREATE FUNCTION %1$I.analytics_report(p_workspace text,p_campaign text DEFAULT NULL,
      p_from date DEFAULT NULL,p_to date DEFAULT NULL,p_zone text DEFAULT ''UTC'',p_bucket text DEFAULT ''day'')
      RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $fn$
      DECLARE result jsonb;
      BEGIN
        IF p_workspace IS NULL OR p_bucket NOT IN (''day'',''week'',''month'') OR
          (p_from IS NOT NULL AND p_to IS NOT NULL AND p_from>p_to) THEN RAISE EXCEPTION ''Invalid analytics filter''; END IF;
        WITH scoped AS MATERIALIZED (
          SELECT * FROM %1$I.analytics_events WHERE workspace_id=p_workspace AND (p_campaign IS NULL OR campaign_id=p_campaign)
        ), period AS MATERIALIZED (
          SELECT * FROM scoped WHERE (p_from IS NULL OR occurred_at>=p_from::timestamp AT TIME ZONE p_zone)
            AND (p_to IS NULL OR occurred_at<(p_to+1)::timestamp AT TIME ZONE p_zone)
        ), contacts AS (
          SELECT campaign_id,lead_id,min(occurred_at) FILTER(WHERE kind=''sent'') AS first_sent,
            min(occurred_at) FILTER(WHERE kind=''opened'') AS first_open,
            min(occurred_at) FILTER(WHERE kind=''clicked'') AS first_click,
            min(occurred_at) FILTER(WHERE kind=''replied'') AS first_reply,
            bool_or(kind=''replied'') AS replied,
            bool_or(kind=''sent'') AS sent, bool_or(kind=''bounced'') AS bounced
          FROM period GROUP BY campaign_id,lead_id
        ), rates AS (
          SELECT count(*) FILTER(WHERE c.sent) AS reached,
            count(*) FILTER(WHERE c.sent OR c.bounced) AS attempted,
            count(*) FILTER(WHERE c.bounced) AS bounced,
            count(*) FILTER(WHERE c.sent AND c.first_open>=c.first_sent) AS opened,
            count(*) FILTER(WHERE c.sent AND c.first_click>=c.first_sent) AS clicked,
            count(*) FILTER(WHERE c.sent AND c.replied AND (c.first_reply>=c.first_sent OR (p_from IS NULL AND p_to IS NULL AND c.first_reply IS NULL))) AS replied
          FROM contacts c
        ), grouped AS (
          SELECT campaign_id,count(*) FILTER(WHERE kind=''sent'') AS sent,
            count(DISTINCT lead_id) FILTER(WHERE kind=''sent'') AS reached,
            count(DISTINCT lead_id) FILTER(WHERE kind=''opened'') AS opened,
            count(DISTINCT lead_id) FILTER(WHERE kind=''clicked'') AS clicked,
            count(DISTINCT lead_id) FILTER(WHERE kind=''replied'') AS replied,
            count(DISTINCT lead_id) FILTER(WHERE kind=''bounced'') AS bounced,
            count(DISTINCT lead_id) FILTER(WHERE kind=''unsubscribed'') AS unsubscribed
          FROM period GROUP BY campaign_id
        ), daily AS (
          SELECT to_char(date_trunc(p_bucket,occurred_at AT TIME ZONE p_zone),''YYYY-MM-DD'') AS date,
            count(*) FILTER(WHERE kind=''sent'') AS sent,
            count(DISTINCT (campaign_id,lead_id)) FILTER(WHERE kind=''sent'') AS reached,
            count(*) FILTER(WHERE kind=''opened'') AS opened,count(*) FILTER(WHERE kind=''clicked'') AS clicked,
            count(*) FILTER(WHERE kind=''replied'') AS replied,count(*) FILTER(WHERE kind=''bounced'') AS bounced,
            count(*) FILTER(WHERE kind=''unsubscribed'') AS unsubscribed
          FROM period WHERE occurred_at IS NOT NULL GROUP BY 1
        ) SELECT jsonb_build_object(
          ''totals'',jsonb_build_object(''sent'',coalesce(sum(sent),0),''reached'',coalesce(sum(reached),0),
            ''opened'',coalesce(sum(opened),0),''clicked'',coalesce(sum(clicked),0),''replied'',coalesce(sum(replied),0),
            ''bounced'',coalesce(sum(bounced),0),''unsubscribed'',coalesce(sum(unsubscribed),0)),
          ''cohort'',(SELECT to_jsonb(rates) FROM rates),
          ''campaigns'',coalesce((SELECT jsonb_agg(to_jsonb(g)) FROM grouped g),''[]''::jsonb),
          ''history'',coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY date) FROM daily d),''[]''::jsonb),
          ''coverage'',jsonb_build_object(''startedAt'',(SELECT started_at FROM %1$I.analytics_coverage),
            ''undated'',(SELECT count(*) FROM scoped WHERE occurred_at IS NULL),
            ''legacy'',(SELECT count(*) FROM scoped WHERE legacy),
            ''firstDate'',(SELECT min((occurred_at AT TIME ZONE p_zone)::date) FROM period)))
          INTO result FROM grouped;
        RETURN result;
      END $fn$',ns);
    EXECUTE format('REVOKE ALL ON %1$I.analytics_events,%1$I.analytics_coverage FROM PUBLIC,anon,authenticated',ns);
    EXECUTE format('GRANT SELECT,INSERT,DELETE ON %I.analytics_events TO service_role',ns);
    EXECUTE format('GRANT SELECT ON %I.analytics_coverage TO service_role',ns);
    EXECUTE format('REVOKE ALL ON FUNCTION %1$I.analytics_report(text,text,date,date,text,text),%1$I.capture_analytics() FROM PUBLIC,anon,authenticated',ns);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %I.analytics_report(text,text,date,date,text,text) TO service_role',ns);
  END LOOP;
END $migration$;
