-- BAYE G32: durable ownership registry for external media jobs.
-- Apply after 027-031 through the reviewed migration process; never auto-run at startup.
BEGIN;
CREATE TABLE IF NOT EXISTS baye_media_jobs (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES baye_accounts(id) ON DELETE RESTRICT,
  media_type TEXT NOT NULL CHECK (media_type = 'video'),
  provider TEXT NOT NULL CHECK (provider = 'fal'),
  provider_request_id TEXT,
  model TEXT NOT NULL,
  plan_id TEXT NOT NULL CHECK (plan_id IN ('pro', 'ultra')),
  status TEXT NOT NULL CHECK (status IN ('submitting','queued','in_progress','completed','failed','unknown')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(provider, provider_request_id)
);
CREATE INDEX IF NOT EXISTS baye_media_jobs_owner_created_idx
  ON baye_media_jobs(account_id, created_at DESC);
COMMIT;
