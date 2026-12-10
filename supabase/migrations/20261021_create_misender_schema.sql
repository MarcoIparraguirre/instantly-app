-- Migration: Create isolated 'misender' schema, tables, RLS policies, and seed data for MiSender
-- Project ID: jxkfkcvosfjitrrknwrp

-- 1. Create Schema
CREATE SCHEMA IF NOT EXISTS misender;

-- 2. Grants to Supabase API roles
GRANT USAGE ON SCHEMA misender TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA misender TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA misender TO anon, authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA misender TO anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA misender GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA misender GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA misender GRANT ALL ON ROUTINES TO anon, authenticated, service_role;

-- 3. Workspaces
CREATE TABLE IF NOT EXISTS misender.workspaces (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    client_name TEXT NOT NULL,
    credits INTEGER DEFAULT 2500,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Sender Accounts
CREATE TABLE IF NOT EXISTS misender.sender_accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    provider TEXT DEFAULT 'smtp',
    smtp_host TEXT,
    smtp_port INTEGER DEFAULT 587,
    smtp_user TEXT,
    smtp_pass TEXT,
    daily_limit INTEGER DEFAULT 50,
    sent_today INTEGER DEFAULT 0,
    status TEXT DEFAULT 'active',
    warmup_enabled BOOLEAN DEFAULT true,
    warmup_today INTEGER DEFAULT 0,
    warmup_total INTEGER DEFAULT 0,
    warmup_rescue_rate NUMERIC DEFAULT 100,
    health_score NUMERIC DEFAULT 95,
    dns_checks JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Campaigns
CREATE TABLE IF NOT EXISTS misender.campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'draft',
    steps JSONB DEFAULT '[]'::jsonb,
    schedule JSONB DEFAULT '{}'::jsonb,
    sender_account_ids TEXT[] DEFAULT '{}'::text[],
    open_tracking BOOLEAN DEFAULT true,
    click_tracking BOOLEAN DEFAULT false,
    stats JSONB DEFAULT '{"sent":0,"opened":0,"replied":0,"bounced":0,"opportunities":0}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Leads (Stores all custom Google Sheets columns in custom_variables)
CREATE TABLE IF NOT EXISTS misender.leads (
    id TEXT PRIMARY KEY,
    campaign_id TEXT REFERENCES misender.campaigns(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    first_name TEXT DEFAULT '',
    last_name TEXT DEFAULT '',
    company_name TEXT DEFAULT '',
    website TEXT DEFAULT '',
    status TEXT DEFAULT 'pending',
    current_step INTEGER DEFAULT 1,
    last_contacted_at TIMESTAMPTZ,
    custom_variables JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_misender_leads_campaign ON misender.leads(campaign_id);
CREATE INDEX IF NOT EXISTS idx_misender_leads_email ON misender.leads(email);

-- 7. Copilot Messages
CREATE TABLE IF NOT EXISTS misender.copilot_messages (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    timestamp TIMESTAMPTZ DEFAULT NOW(),
    approval JSONB,
    tool_results JSONB
);

-- 8. Enable Row Level Security and Allow Operations
ALTER TABLE misender.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE misender.sender_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE misender.campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE misender.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE misender.copilot_messages ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow all on workspaces' AND tablename = 'workspaces' AND schemaname = 'misender') THEN
        CREATE POLICY "Allow all on workspaces" ON misender.workspaces FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow all on sender_accounts' AND tablename = 'sender_accounts' AND schemaname = 'misender') THEN
        CREATE POLICY "Allow all on sender_accounts" ON misender.sender_accounts FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow all on campaigns' AND tablename = 'campaigns' AND schemaname = 'misender') THEN
        CREATE POLICY "Allow all on campaigns" ON misender.campaigns FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow all on leads' AND tablename = 'leads' AND schemaname = 'misender') THEN
        CREATE POLICY "Allow all on leads" ON misender.leads FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'Allow all on copilot_messages' AND tablename = 'copilot_messages' AND schemaname = 'misender') THEN
        CREATE POLICY "Allow all on copilot_messages" ON misender.copilot_messages FOR ALL TO anon, authenticated, service_role USING (true) WITH CHECK (true);
    END IF;
END $$;

-- 9. Seed Workspaces

-- 10. Seed Sender Accounts

-- 11. Seed Campaigns

-- 12. Seed Leads
