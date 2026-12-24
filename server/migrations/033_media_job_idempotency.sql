-- BAYE G33: durable Motion idempotency and one-time quota refund marker.
-- Apply after migration 032 through the reviewed migration process; never auto-run at startup.
BEGIN;
ALTER TABLE baye_media_jobs
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT,
  ADD COLUMN IF NOT EXISTS payload_sha256 CHAR(64),
  ADD COLUMN IF NOT EXISTS quota_refunded BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS baye_media_jobs_account_idempotency_uidx
  ON baye_media_jobs(account_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE baye_media_jobs
  ADD CONSTRAINT baye_media_jobs_payload_sha256_check
  CHECK (payload_sha256 IS NULL OR payload_sha256 ~ '^[a-f0-9]{64}$');
COMMIT;
