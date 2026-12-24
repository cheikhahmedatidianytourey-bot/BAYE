-- Integration checks for 032_media_job_ownership.sql.
-- Run against disposable PostgreSQL after migrations 027-031.
BEGIN;
DO $$
DECLARE
  v_account_id UUID;
  rejected BOOLEAN;
BEGIN
  INSERT INTO baye_accounts(token_hash, plan_id)
  VALUES (repeat('9', 64), 'free')
  RETURNING id INTO v_account_id;

  INSERT INTO baye_media_jobs(
    id, account_id, media_type, provider, provider_request_id, model, plan_id, status
  ) VALUES (
    '8b6c3b16-6c8f-4a37-8c8f-4b9d7f3c2a13', v_account_id, 'video', 'fal',
    'fal_sql_test_0001', 'fal-ai/kling-video/v2.1/standard/text-to-video', 'pro', 'queued'
  );

  IF NOT EXISTS (
    SELECT 1 FROM baye_media_jobs
    WHERE account_id = v_account_id AND provider_request_id = 'fal_sql_test_0001'
  ) THEN
    RAISE EXCEPTION 'media job ownership record was not stored';
  END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_media_jobs(
      id, account_id, media_type, provider, provider_request_id, model, plan_id, status
    ) VALUES (
      '8b6c3b16-6c8f-4a37-8c8f-4b9d7f3c2a14', v_account_id, 'video', 'fal',
      'fal_sql_test_0001', 'fal-ai/kling-video/v2.1/standard/text-to-video', 'pro', 'queued'
    );
  EXCEPTION WHEN unique_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'duplicate provider request id was accepted'; END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_media_jobs(
      id, account_id, media_type, provider, model, plan_id, status
    ) VALUES (
      '8b6c3b16-6c8f-4a37-8c8f-4b9d7f3c2a15', v_account_id, 'image', 'fal',
      'fal-ai/flux/schnell', 'pro', 'queued'
    );
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'non-video media job was accepted'; END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_media_jobs(
      id, account_id, media_type, provider, model, plan_id, status
    ) VALUES (
      '8b6c3b16-6c8f-4a37-8c8f-4b9d7f3c2a16', v_account_id, 'video', 'fal',
      'fal-ai/kling-video/v2.1/standard/text-to-video', 'free', 'queued'
    );
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'FREE media job was accepted'; END IF;
END $$;
ROLLBACK;
