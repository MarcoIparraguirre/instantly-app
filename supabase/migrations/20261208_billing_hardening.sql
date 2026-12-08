-- Migration: 20261208_billing_hardening.sql
-- Description:
--   1. Extend workspaces with billing_cycle, current_period_end, and billing_customer_id in both schemas.
--   2. Create billing_events idempotency & payment audit table in both 'misender' and 'misender_staging'.
--   3. Enable RLS, grant ALL to service_role, and revoke anon access.

-- ============================================================================
-- 1. Extend workspaces in 'misender' and 'misender_staging'
-- ============================================================================
ALTER TABLE misender.workspaces
    ADD COLUMN IF NOT EXISTS billing_cycle TEXT,
    ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS billing_customer_id TEXT;

ALTER TABLE misender_staging.workspaces
    ADD COLUMN IF NOT EXISTS billing_cycle TEXT,
    ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS billing_customer_id TEXT;

-- ============================================================================
-- 2. Create billing_events idempotency table in 'misender' & 'misender_staging'
-- ============================================================================
CREATE TABLE IF NOT EXISTS misender.billing_events (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    event_type TEXT NOT NULL,
    workspace_id TEXT,
    plan TEXT,
    status TEXT,
    amount NUMERIC,
    currency TEXT,
    payload JSONB DEFAULT '{}'::jsonb,
    processed_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS misender_staging.billing_events (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    event_type TEXT NOT NULL,
    workspace_id TEXT,
    plan TEXT,
    status TEXT,
    amount NUMERIC,
    currency TEXT,
    payload JSONB DEFAULT '{}'::jsonb,
    processed_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_misender_billing_events_workspace
    ON misender.billing_events(workspace_id);

CREATE INDEX IF NOT EXISTS idx_misender_staging_billing_events_workspace
    ON misender_staging.billing_events(workspace_id);

-- ============================================================================
-- 3. RLS, Grants & Anon Revocation
-- ============================================================================
ALTER TABLE misender.billing_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE misender_staging.billing_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE misender.billing_events FROM anon, authenticated;
REVOKE ALL ON TABLE misender_staging.billing_events FROM anon, authenticated;

GRANT ALL ON TABLE misender.billing_events TO service_role;
GRANT ALL ON TABLE misender_staging.billing_events TO service_role;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'Service role full access on billing_events'
          AND tablename = 'billing_events'
          AND schemaname = 'misender'
    ) THEN
        CREATE POLICY "Service role full access on billing_events"
            ON misender.billing_events
            FOR ALL
            TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'Service role full access on billing_events'
          AND tablename = 'billing_events'
          AND schemaname = 'misender_staging'
    ) THEN
        CREATE POLICY "Service role full access on billing_events"
            ON misender_staging.billing_events
            FOR ALL
            TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;
END $$;
