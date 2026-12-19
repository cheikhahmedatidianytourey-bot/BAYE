-- Integration checks for 030_account_sessions.sql.
-- Run against a disposable PostgreSQL database after migrations 027-029.
BEGIN;

DO $$
DECLARE
  v_account_id UUID;
  rejected BOOLEAN;
BEGIN
  INSERT INTO baye_accounts(token_hash, plan_id, email, password_hash)
  VALUES (repeat('e', 64), 'free', 'account-test@example.invalid', repeat('a', 32) || ':' || repeat('b', 128))
  RETURNING id INTO v_account_id;

  INSERT INTO baye_account_sessions(token_hash, account_id, expires_at)
  VALUES (repeat('f', 64), v_account_id, NOW() + INTERVAL '1 day');

  IF NOT EXISTS (
    SELECT 1 FROM baye_account_sessions
    WHERE token_hash = repeat('f', 64) AND account_id = v_account_id
      AND expires_at > NOW()
  ) THEN
    RAISE EXCEPTION 'account session was not persisted';
  END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_accounts(token_hash, plan_id, email, password_hash)
    VALUES (repeat('1', 64), 'free', 'ACCOUNT-TEST@example.invalid', repeat('a', 32) || ':' || repeat('b', 128));
  EXCEPTION WHEN unique_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'case-insensitive duplicate email was accepted';
  END IF;

  DELETE FROM baye_account_sessions WHERE token_hash = repeat('f', 64);
  IF EXISTS (SELECT 1 FROM baye_account_sessions WHERE token_hash = repeat('f', 64)) THEN
    RAISE EXCEPTION 'account session revocation failed';
  END IF;
END $$;

ROLLBACK;
