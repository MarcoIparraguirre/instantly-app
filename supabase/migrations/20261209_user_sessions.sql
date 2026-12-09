-- Migration: 20261209_user_sessions.sql
-- Description:
--   1. Create user_sessions table in both 'misender' and 'misender_staging' to support
--      immediate server-side session revocation, logout-everywhere, and sliding idle timeouts.
--   2. Add partial indexes for active session lookups by user_id and lower(email) plus expiry index.
--   3. Enable strict RLS and grant exclusive access to service_role (zero anon/authenticated access).

-- ============================================================================
-- 1. Production Schema ('misender')
-- ============================================================================
CREATE TABLE IF NOT EXISTS misender.user_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin', 'campaign_manager', 'viewer')),
    agency_id TEXT DEFAULT NULL,
    workspace_id TEXT NOT NULL DEFAULT '',
    ip_address TEXT DEFAULT NULL,
    user_agent TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ DEFAULT NULL,
    revoke_reason TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_active
    ON misender.user_sessions (user_id, last_seen_at DESC)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_email_active
    ON misender.user_sessions (lower(email), last_seen_at DESC)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_expires_at
    ON misender.user_sessions (expires_at);

-- ============================================================================
-- 2. Staging Schema ('misender_staging')
-- ============================================================================
CREATE TABLE IF NOT EXISTS misender_staging.user_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin', 'admin', 'campaign_manager', 'viewer')),
    agency_id TEXT DEFAULT NULL,
    workspace_id TEXT NOT NULL DEFAULT '',
    ip_address TEXT DEFAULT NULL,
    user_agent TEXT DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ DEFAULT NULL,
    revoke_reason TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_staging_user_active
    ON misender_staging.user_sessions (user_id, last_seen_at DESC)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_staging_email_active
    ON misender_staging.user_sessions (lower(email), last_seen_at DESC)
    WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_user_sessions_staging_expires_at
    ON misender_staging.user_sessions (expires_at);

-- ============================================================================
-- 3. Strict RLS & Privileges (service_role ONLY — zero anon/authenticated access)
-- ============================================================================
ALTER TABLE misender.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE misender_staging.user_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE misender.user_sessions FROM anon, authenticated;
REVOKE ALL ON TABLE misender_staging.user_sessions FROM anon, authenticated;

GRANT ALL ON TABLE misender.user_sessions TO service_role;
GRANT ALL ON TABLE misender_staging.user_sessions TO service_role;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'Service role full access on user_sessions'
          AND tablename = 'user_sessions'
          AND schemaname = 'misender'
    ) THEN
        CREATE POLICY "Service role full access on user_sessions"
            ON misender.user_sessions
            FOR ALL
            TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE policyname = 'Service role full access on user_sessions'
          AND tablename = 'user_sessions'
          AND schemaname = 'misender_staging'
    ) THEN
        CREATE POLICY "Service role full access on user_sessions"
            ON misender_staging.user_sessions
            FOR ALL
            TO service_role
            USING (true)
            WITH CHECK (true);
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
