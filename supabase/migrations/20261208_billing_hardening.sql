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

-- Migration: 20261208_payment_gateways.sql
-- Description:
--   1. Create payment_gateways table in both 'misender' and 'misender_staging' to store
--      Super Admin managed billing gateway configurations with AES-256-GCM encrypted secrets.
--   2. Enable RLS, revoke ALL privileges from anon and authenticated roles, and grant
--      exclusive access to service_role.

-- ============================================================================
-- 1. Production Schema ('misender')
-- ============================================================================
CREATE TABLE IF NOT EXISTS misender.payment_gateways (
    provider TEXT PRIMARY KEY CHECK (provider IN ('mercadopago', 'lemonsqueezy', 'stripe')),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    mode TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'live')),
    credentials_encrypted JSONB NOT NULL DEFAULT '{}'::jsonb,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_tested_at TIMESTAMPTZ DEFAULT NULL,
    last_test_status TEXT DEFAULT NULL CHECK (last_test_status IN ('ok', 'error') OR last_test_status IS NULL),
    last_test_message TEXT DEFAULT NULL,
    updated_by TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. Staging Schema ('misender_staging')
-- ============================================================================
CREATE TABLE IF NOT EXISTS misender_staging.payment_gateways (
    provider TEXT PRIMARY KEY CHECK (provider IN ('mercadopago', 'lemonsqueezy', 'stripe')),
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    mode TEXT NOT NULL DEFAULT 'test' CHECK (mode IN ('test', 'live')),
    credentials_encrypted JSONB NOT NULL DEFAULT '{}'::jsonb,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_tested_at TIMESTAMPTZ DEFAULT NULL,
    last_test_status TEXT DEFAULT NULL CHECK (last_test_status IN ('ok', 'error') OR last_test_status IS NULL),
    last_test_message TEXT DEFAULT NULL,
    updated_by TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. Strict RLS & Privileges (service_role ONLY — zero anon/authenticated access)
-- ============================================================================
ALTER TABLE misender.payment_gateways ENABLE ROW LEVEL SECURITY;
ALTER TABLE misender_staging.payment_gateways ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE misender.payment_gateways FROM anon, authenticated;
REVOKE ALL ON TABLE misender_staging.payment_gateways FROM anon, authenticated;

GRANT ALL ON TABLE misender.payment_gateways TO service_role;
GRANT ALL ON TABLE misender_staging.payment_gateways TO service_role;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'Service role full access on payment_gateways'
          AND tablename = 'payment_gateways'
          AND schemaname = 'misender'
    ) THEN
        CREATE POLICY "Service role full access on payment_gateways"
            ON misender.payment_gateways
            FOR ALL
            TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'Service role full access on payment_gateways'
          AND tablename = 'payment_gateways'
          AND schemaname = 'misender_staging'
    ) THEN
        CREATE POLICY "Service role full access on payment_gateways"
            ON misender_staging.payment_gateways
            FOR ALL
            TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
