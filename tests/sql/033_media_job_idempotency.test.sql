BEGIN;
DO $$
DECLARE
  required_columns TEXT[] := ARRAY['idempotency_key','payload_sha256','quota_refunded'];
  missing_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO missing_count
  FROM unnest(required_columns) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'baye_media_jobs'
      AND column_name = required.column_name
  );
  IF missing_count <> 0 THEN
    RAISE EXCEPTION 'Motion idempotency columns are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = current_schema()
      AND tablename = 'baye_media_jobs'
      AND indexname = 'baye_media_jobs_account_idempotency_uidx'
      AND indexdef ILIKE '%UNIQUE%'
  ) THEN
    RAISE EXCEPTION 'Account-scoped idempotency unique index is missing';
  END IF;
END $$;
ROLLBACK;
