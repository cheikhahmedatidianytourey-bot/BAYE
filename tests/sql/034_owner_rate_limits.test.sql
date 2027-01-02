-- Integration checks for 034_owner_rate_limits.sql.
-- Run against a disposable PostgreSQL database after applying migration 034.
BEGIN;

INSERT INTO baye_owner_rate_limits (
  bucket_key, window_started_at, hits, expires_at
) VALUES (
  repeat('b', 64), NOW(), 1, NOW() + INTERVAL '5 minutes'
);

DO $$
DECLARE
  rejected BOOLEAN;
BEGIN
  rejected := FALSE;
  BEGIN
    INSERT INTO baye_owner_rate_limits (
      bucket_key, window_started_at, hits, expires_at
    ) VALUES (
      'not-a-sha256-key', NOW(), 1, NOW() + INTERVAL '5 minutes'
    );
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'invalid OWNER rate-limit key was accepted';
  END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_owner_rate_limits (
      bucket_key, window_started_at, hits, expires_at
    ) VALUES (
      repeat('c', 64), NOW(), 0, NOW() + INTERVAL '5 minutes'
    );
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'zero OWNER rate-limit hits were accepted';
  END IF;
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
     WHERE schemaname = current_schema()
       AND indexname = 'baye_owner_rate_limits_expiry_idx'
  ) THEN
    RAISE EXCEPTION 'OWNER rate-limit expiry index is missing';
  END IF;
END;
$$;

ROLLBACK;
