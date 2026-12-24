BEGIN;
DO $$
DECLARE
  period_type TEXT;
  period_nullable TEXT;
BEGIN
  SELECT data_type, is_nullable INTO period_type, period_nullable
  FROM information_schema.columns
  WHERE table_schema = current_schema()
    AND table_name = 'baye_media_jobs'
    AND column_name = 'period_month';

  IF period_type IS DISTINCT FROM 'date' OR period_nullable IS DISTINCT FROM 'NO' THEN
    RAISE EXCEPTION 'baye_media_jobs.period_month must be a NOT NULL date';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'baye_media_jobs'
      AND column_name = 'period_month'
      AND column_default IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'baye_media_jobs.period_month UTC default is missing';
  END IF;
END $$;
ROLLBACK;
