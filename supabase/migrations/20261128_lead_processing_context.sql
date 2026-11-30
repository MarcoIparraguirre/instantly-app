ALTER TABLE misender.leads
  ADD COLUMN IF NOT EXISTS processing_context JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE misender_staging.leads
  ADD COLUMN IF NOT EXISTS processing_context JSONB NOT NULL DEFAULT '{}'::jsonb;
