-- Integration checks for 035_owner_enrollment_authorization.sql.
-- Run against a disposable PostgreSQL database after applying migration 035.
BEGIN;

INSERT INTO baye_owner_enrollment_authorizations (owner_id, consumed_at)
VALUES ('owner-enrollment-sql-test', NOW());

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM baye_owner_enrollment_authorizations
     WHERE owner_id = 'owner-enrollment-sql-test'
       AND consumed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'OWNER enrollment authorization was not persisted as consumed';
  END IF;
END;
$$;

ROLLBACK;
