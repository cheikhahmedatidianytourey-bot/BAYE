-- BAYE OWNER passkey and short-lived session storage.
-- Apply only after review and backup; never auto-run at application startup.
BEGIN;

CREATE TABLE IF NOT EXISTS baye_owner_passkeys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id TEXT NOT NULL,
  credential_id TEXT NOT NULL UNIQUE,
  public_key BYTEA NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0),
  transports TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  device_type TEXT NOT NULL CHECK (device_type IN ('singleDevice', 'multiDevice')),
  backed_up BOOLEAN NOT NULL DEFAULT FALSE,
  label TEXT NOT NULL DEFAULT 'Téléphone propriétaire'
    CHECK (length(trim(label)) BETWEEN 1 AND 80),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS baye_owner_passkeys_owner_status_idx
  ON baye_owner_passkeys(owner_id, status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS baye_owner_passkeys_one_active_per_owner_idx
  ON baye_owner_passkeys(owner_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS baye_owner_webauthn_challenges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('registration', 'authentication')),
  challenge TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS baye_owner_webauthn_challenges_expiry_idx
  ON baye_owner_webauthn_challenges(expires_at);
CREATE INDEX IF NOT EXISTS baye_owner_webauthn_challenges_lookup_idx
  ON baye_owner_webauthn_challenges(owner_id, purpose, challenge);

CREATE TABLE IF NOT EXISTS baye_owner_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id TEXT NOT NULL,
  token_hash CHAR(64) NOT NULL UNIQUE
    CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS baye_owner_sessions_active_idx
  ON baye_owner_sessions(owner_id, expires_at)
  WHERE revoked_at IS NULL;

COMMIT;
