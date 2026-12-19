-- G27 unified account authentication. Extends the existing 027 account schema;
-- does not replace baye_accounts or baye_usage_ledger.
BEGIN;
ALTER TABLE baye_accounts ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE baye_accounts ADD COLUMN IF NOT EXISTS password_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS baye_accounts_email_unique
  ON baye_accounts (LOWER(email)) WHERE email IS NOT NULL;
CREATE TABLE IF NOT EXISTS baye_account_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES baye_accounts(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS baye_account_sessions_account_idx
  ON baye_account_sessions(account_id);
COMMIT;
