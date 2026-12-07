-- BAYE OWNER persistent control-plane foundation.
-- Apply only through the reviewed migration process; never auto-run at startup.
BEGIN;

CREATE TABLE IF NOT EXISTS baye_owner_admins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 120),
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 254),
  credential_hash CHAR(64) NOT NULL UNIQUE
    CHECK (credential_hash ~ '^[a-f0-9]{64}$'),
  permissions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  created_by_owner_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  CHECK (permissions <@ ARRAY[
    'billing:read', 'billing:manage',
    'plans:read', 'plans:manage',
    'users:read', 'users:support',
    'providers:read', 'audit:read'
  ]::TEXT[]),
  CHECK ((status = 'active' AND revoked_at IS NULL)
      OR (status = 'revoked' AND revoked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS baye_owner_admins_status_idx
  ON baye_owner_admins(status, created_at DESC);

CREATE TABLE IF NOT EXISTS baye_owner_audit (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('owner', 'admin', 'system')),
  action TEXT NOT NULL CHECK (length(trim(action)) BETWEEN 1 AND 120),
  target_type TEXT NOT NULL CHECK (length(trim(target_type)) BETWEEN 1 AND 80),
  target_id TEXT NOT NULL CHECK (length(target_id) <= 200),
  before_data JSONB,
  after_data JSONB,
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 1000),
  request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS baye_owner_audit_created_idx
  ON baye_owner_audit(created_at DESC);
CREATE INDEX IF NOT EXISTS baye_owner_audit_actor_idx
  ON baye_owner_audit(actor_id, created_at DESC);

-- Reject ordinary row mutations and table truncation.
CREATE OR REPLACE FUNCTION baye_reject_owner_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'baye_owner_audit is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS baye_owner_audit_no_update ON baye_owner_audit;
CREATE TRIGGER baye_owner_audit_no_update
  BEFORE UPDATE OR DELETE ON baye_owner_audit
  FOR EACH ROW EXECUTE FUNCTION baye_reject_owner_audit_mutation();

DROP TRIGGER IF EXISTS baye_owner_audit_no_truncate ON baye_owner_audit;
CREATE TRIGGER baye_owner_audit_no_truncate
  BEFORE TRUNCATE ON baye_owner_audit
  FOR EACH STATEMENT EXECUTE FUNCTION baye_reject_owner_audit_mutation();

COMMIT;
