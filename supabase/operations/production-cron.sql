-- Hosted production only. Run after Vercel is ready and the GitHub schedules are retired.
CREATE SCHEMA IF NOT EXISTS sendipides_ops;
REVOKE ALL ON SCHEMA sendipides_ops FROM PUBLIC, anon, authenticated, service_role;
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS http WITH SCHEMA sendipides_ops;

CREATE OR REPLACE FUNCTION sendipides_ops.call_job(job text, timeout_ms integer)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  token text;
  reply sendipides_ops.http_response;
  result jsonb;
BEGIN
  IF job IS NULL OR job NOT IN ('dispatch','unibox-sync','warmup','heartbeat') THEN
    RAISE EXCEPTION 'Unknown Sendipides job';
  END IF;
  SELECT decrypted_secret INTO STRICT token FROM vault.decrypted_secrets
    WHERE name = 'sendipides_production_scheduler';
  PERFORM set_config('http.curlopt_timeout_ms', timeout_ms::text, true);
  PERFORM set_config('http.curlopt_connecttimeout_ms', '5000', true);
  SELECT * INTO reply FROM sendipides_ops.http((
    'POST', 'https://instantly-app-ten.vercel.app/api/cron/' || job,
    ARRAY[ROW('Authorization','Bearer ' || token)::sendipides_ops.http_header],
    'application/json', '{}'
  )::sendipides_ops.http_request);
  IF reply.status IS DISTINCT FROM 200 THEN
    RAISE EXCEPTION 'Sendipides % returned HTTP %', job, reply.status;
  END IF;
  result := reply.content::jsonb;
  IF result->'success' IS DISTINCT FROM 'true'::jsonb THEN
    RAISE EXCEPTION 'Sendipides % did not confirm success', job;
  END IF;
  IF job IN ('dispatch','unibox-sync') AND
     (jsonb_typeof(result->'more') IS DISTINCT FROM 'boolean' OR result->'failed' IS DISTINCT FROM '0'::jsonb) THEN
    RAISE EXCEPTION 'Invalid batch result for %', job;
  END IF;
  RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION sendipides_ops.run_mail_window()
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  deadline timestamptz := clock_timestamp() + interval '9 minutes 40 seconds';
  pending text[] := ARRAY['dispatch','unibox-sync'];
  remaining text[];
  failures text[] := '{}';
  job text;
  result jsonb;
  budget integer;
BEGIN
  WHILE cardinality(pending) > 0 LOOP
    remaining := '{}';
    FOREACH job IN ARRAY pending LOOP
      budget := least(100000, floor(extract(epoch FROM deadline - clock_timestamp()) * 1000)::integer);
      IF budget < 1000 THEN
        RAISE EXCEPTION 'Sendipides processing window expired, outstanding jobs: %', pending;
      END IF;
      BEGIN
        result := sendipides_ops.call_job(job, budget);
        IF (result->>'more')::boolean THEN
          remaining := array_append(remaining, job);
        END IF;
      EXCEPTION WHEN OTHERS THEN
        -- Record only the job name. HTTP errors can contain private data.
        failures := array_append(failures, job);
      END;
    END LOOP;
    pending := remaining;
  END LOOP;
  IF cardinality(failures) > 0 THEN
    RAISE EXCEPTION 'Sendipides jobs failed: %', failures;
  END IF;
  PERFORM sendipides_ops.call_job('heartbeat', 15000);
END;
$function$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sendipides_ops FROM PUBLIC, anon, authenticated, service_role;

DO $check$
BEGIN
  IF NOT EXISTS (SELECT FROM vault.secrets WHERE name = 'sendipides_production_scheduler') THEN
    RAISE EXCEPTION 'Provision the production scheduler credential in Vault first';
  END IF;
END;
$check$;
SELECT cron.schedule('sendipides-production-mail', '*/15 * * * *',
                     'SELECT sendipides_ops.run_mail_window()');
SELECT cron.schedule('sendipides-production-warmup', '7 */2 * * *',
                     $$DO $job$ BEGIN PERFORM sendipides_ops.call_job('warmup', 100000); END $job$;$$);
