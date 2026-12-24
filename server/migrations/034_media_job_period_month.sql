-- BAYE G61: persist the exact UTC quota month on each media job for deterministic refunds.
BEGIN;
ALTER TABLE baye_media_jobs
  ADD COLUMN IF NOT EXISTS period_month DATE;

UPDATE baye_media_jobs
SET period_month = date_trunc('month', created_at AT TIME ZONE 'UTC')::date
WHERE period_month IS NULL;

ALTER TABLE baye_media_jobs
  ALTER COLUMN period_month SET DEFAULT (date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date),
  ALTER COLUMN period_month SET NOT NULL;
COMMIT;
