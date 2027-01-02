-- One-time authorization state for the first BAYE OWNER passkey enrollment.
-- The enrollment token hash remains in server configuration; the raw token is never stored.
-- Apply only after review and backup; never auto-run at application startup.
BEGIN;

CREATE TABLE IF NOT EXISTS baye_owner_enrollment_authorizations (
  owner_id TEXT PRIMARY KEY,
  consumed_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
