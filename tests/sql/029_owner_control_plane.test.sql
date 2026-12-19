-- Integration checks for 029_owner_control_plane.sql.
-- Run against a disposable PostgreSQL database after applying migrations 027 and 029.
BEGIN;

INSERT INTO baye_owner_admins (
  display_name, email, credential_hash, permissions, created_by_owner_id
) VALUES (
  'BAYE test admin',
  'owner-admin-test@example.invalid',
  repeat('a', 64),
  ARRAY['users:read', 'audit:read'],
  'owner-test'
);

DO $$
DECLARE
  audit_id BIGINT;
  rejected BOOLEAN;
  audit_count BIGINT;
BEGIN
  rejected := FALSE;
  BEGIN
    INSERT INTO baye_owner_admins (
      display_name, email, credential_hash, permissions, created_by_owner_id
    ) VALUES (
      'Invalid admin', 'invalid-admin-test@example.invalid', repeat('b', 64),
      ARRAY['system:manage'], 'owner-test'
    );
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'owner-only permission was accepted for an admin';
  END IF;

  UPDATE baye_owner_admins
     SET status = 'revoked', revoked_at = NOW(), updated_at = NOW()
   WHERE email = 'owner-admin-test@example.invalid';
  IF NOT EXISTS (
    SELECT 1 FROM baye_owner_admins
     WHERE email = 'owner-admin-test@example.invalid'
       AND status = 'revoked' AND revoked_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'admin revocation state was not persisted';
  END IF;

  INSERT INTO baye_owner_audit (
    actor_id, actor_role, action, target_type, target_id, after_data
  ) VALUES (
    'owner-test', 'owner', 'admin.revoked', 'admin', 'test-admin',
    '{"status":"revoked"}'::jsonb
  ) RETURNING id INTO audit_id;

  rejected := FALSE;
  BEGIN
    UPDATE baye_owner_audit SET action = 'tampered' WHERE id = audit_id;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'audit UPDATE was not rejected';
  END IF;

  rejected := FALSE;
  BEGIN
    DELETE FROM baye_owner_audit WHERE id = audit_id;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'audit DELETE was not rejected';
  END IF;

  rejected := FALSE;
  BEGIN
    EXECUTE 'TRUNCATE TABLE baye_owner_audit';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'audit TRUNCATE was not rejected';
  END IF;

  SELECT count(*) INTO audit_count FROM baye_owner_audit WHERE id = audit_id;
  IF audit_count <> 1 THEN
    RAISE EXCEPTION 'audit event did not survive rejected mutations';
  END IF;
END;
$$;

ROLLBACK;
