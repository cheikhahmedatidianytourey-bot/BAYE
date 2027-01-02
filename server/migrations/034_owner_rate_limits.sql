-- Shared PostgreSQL fixed-window limiter for BAYE OWNER WebAuthn endpoints.
-- Apply only after review; never auto-run at application startup.
BEGIN;
CREATE TABLE IF NOT EXISTS baye_owner_rate_limits (
  bucket_key CHAR(64) PRIMARY KEY CHECK (bucket_key ~ '^[a-f0-9]{64}$'),
  window_started_at TIMESTAMPTZ NOT NULL,
  hits INTEGER NOT NULL CHECK (hits > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  CHECK (expires_at > window_started_at)
);
CREATE INDEX IF NOT EXISTS baye_owner_rate_limits_expiry_idx ON baye_owner_rate_limits(expires_at);
COMMIT;