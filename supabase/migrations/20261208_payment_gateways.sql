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
