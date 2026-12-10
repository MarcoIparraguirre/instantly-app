ALTER TABLE misender.workspaces
  ALTER COLUMN trial_ends_at SET DEFAULT (now() + interval '12 days');

ALTER TABLE misender_staging.workspaces
  ALTER COLUMN trial_ends_at SET DEFAULT (now() + interval '12 days');
