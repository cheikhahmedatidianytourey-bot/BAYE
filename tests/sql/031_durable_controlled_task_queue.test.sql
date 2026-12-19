-- Integration checks for 031_durable_controlled_task_queue.sql.
-- Run against disposable PostgreSQL after migrations 027-030.
BEGIN;
DO $$
DECLARE
  account_id UUID;
  v_task_id UUID := '8b6c3b16-6c8f-4a37-8c8f-4b9d7f3c2a11';
  rejected BOOLEAN := FALSE;
BEGIN
  INSERT INTO baye_accounts(token_hash, plan_id)
  VALUES (repeat('a',64), 'free') RETURNING id INTO account_id;

  INSERT INTO baye_controlled_tasks(id,task_type,reference,stage,created_at,updated_at,event_count)
  VALUES (v_task_id,'dataset-validation','sql-test:1','queued',NOW(),NOW(),1);

  INSERT INTO baye_controlled_task_events(task_id,sequence,nonce,stage,note,occurred_at,previous_hmac,event_hmac)
  VALUES (v_task_id,1,'sql_nonce_test_0001','queued','',NOW(),repeat('0',64),repeat('b',64));

  IF NOT EXISTS (SELECT 1 FROM baye_controlled_task_events WHERE task_id=v_task_id AND sequence=1) THEN
    RAISE EXCEPTION 'durable task event was not stored';
  END IF;

  BEGIN
    INSERT INTO baye_controlled_task_events(task_id,sequence,nonce,stage,note,occurred_at,previous_hmac,event_hmac)
    VALUES (task_id,2,'sql_nonce_test_0001','review-pending','',NOW(),repeat('b',64),repeat('c',64));
  EXCEPTION WHEN unique_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'duplicate nonce was accepted'; END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_controlled_tasks(id,task_type,reference,stage,created_at,updated_at,event_count)
    VALUES ('8b6c3b16-6c8f-4a37-8c8f-4b9d7f3c2a12','shell','bad','queued',NOW(),NOW(),1);
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'non-allowlisted task type was accepted'; END IF;
END $$;
ROLLBACK;
