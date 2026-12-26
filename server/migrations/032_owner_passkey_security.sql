-- BAYE OWNER: two-factor passkey + owner-selected secret code.
-- Apply after migration 031. This migration is intentionally not executed at startup.
BEGIN;

CREATE TABLE IF NOT EXISTS baye_owner_security (
  owner_id TEXT PRIMARY KEY,
  passphrase_salt BYTEA NOT NULL CHECK (octet_length(passphrase_salt) = 16),
  passphrase_hash BYTEA NOT NULL CHECK (octet_length(passphrase_hash) = 64),
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS baye_owner_passkeys (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES baye_owner_security(owner_id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key BYTEA NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  device_type TEXT NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
  backed_up BOOLEAN NOT NULL DEFAULT FALSE,
  label TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CHECK ((status = 'active' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS baye_owner_passkeys_owner_status_idx
  ON baye_owner_passkeys(owner_id, status, created_at DESC);

CREATE TABLE IF NOT EXISTS baye_owner_preauth (
  token_hash CHAR(64) PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  owner_id TEXT NOT NULL REFERENCES baye_owner_security(owner_id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS baye_owner_preauth_expiry_idx ON baye_owner_preauth(expires_at);

CREATE TABLE IF NOT EXISTS baye_owner_challenges (
  id UUID PRIMARY KEY,
  owner_id TEXT NOT NULL,
  challenge TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('initial-enrollment', 'authentication', 'add-passkey')),
  context_hash CHAR(64),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (context_hash IS NULL OR context_hash ~ '^[a-f0-9]{64}$')
);
CREATE INDEX IF NOT EXISTS baye_owner_challenges_expiry_idx
  ON baye_owner_challenges(owner_id, purpose, expires_at);

CREATE TABLE IF NOT EXISTS baye_owner_sessions (
  token_hash CHAR(64) PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  owner_id TEXT NOT NULL REFERENCES baye_owner_security(owner_id) ON DELETE CASCADE,
  passkey_id UUID NOT NULL REFERENCES baye_owner_passkeys(id) ON DELETE RESTRICT,
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS baye_owner_sessions_owner_expiry_idx
  ON baye_owner_sessions(owner_id, expires_at DESC);

COMMIT;
