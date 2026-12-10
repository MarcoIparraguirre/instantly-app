-- Migration: Clean Zero-State Reset, Agency Hierarchy (agency_id) & Access Codes
-- Project ID: jxkfkcvosfjitrrknwrp

CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE misender.workspaces
  ADD COLUMN IF NOT EXISTS agency_id TEXT DEFAULT NULL;
ALTER TABLE misender_staging.workspaces
  ADD COLUMN IF NOT EXISTS agency_id TEXT DEFAULT NULL;

ALTER TABLE misender.user_profiles
  ADD COLUMN IF NOT EXISTS agency_id TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS access_code TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS allowed_workspace_ids TEXT[] DEFAULT NULL;
ALTER TABLE misender_staging.user_profiles
  ADD COLUMN IF NOT EXISTS agency_id TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS access_code TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS allowed_workspace_ids TEXT[] DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_misender_workspaces_agency ON misender.workspaces(agency_id);
CREATE INDEX IF NOT EXISTS idx_misender_staging_workspaces_agency ON misender_staging.workspaces(agency_id);
CREATE INDEX IF NOT EXISTS idx_misender_user_profiles_agency ON misender.user_profiles(agency_id);
CREATE INDEX IF NOT EXISTS idx_misender_staging_user_profiles_agency ON misender_staging.user_profiles(agency_id);

NOTIFY pgrst, 'reload schema';

ALTER TABLE misender.user_profiles
  ADD COLUMN IF NOT EXISTS allowed_workspace_ids TEXT[] DEFAULT NULL;
ALTER TABLE misender_staging.user_profiles
  ADD COLUMN IF NOT EXISTS allowed_workspace_ids TEXT[] DEFAULT NULL;
NOTIFY pgrst, 'reload schema';
