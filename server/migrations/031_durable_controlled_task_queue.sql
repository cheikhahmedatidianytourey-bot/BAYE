-- BAYE v6.6: durable controlled-task metadata and tamper-evident event chain.
-- Apply after migrations 027-030. No task payloads or worker execution are stored.
BEGIN;
CREATE TABLE IF NOT EXISTS baye_controlled_tasks (
  id UUID PRIMARY KEY,
  task_type TEXT NOT NULL CHECK (task_type IN ('dataset-validation','model-evaluation-plan','resource-inspection')),
  reference TEXT NOT NULL CHECK (length(btrim(reference)) BETWEEN 1 AND 160),
  stage TEXT NOT NULL CHECK (stage IN ('queued','review-pending','blocked','cancelled')),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  event_count INTEGER NOT NULL DEFAULT 0 CHECK (event_count BETWEEN 0 AND 20)
);
CREATE TABLE IF NOT EXISTS baye_controlled_task_events (
  id BIGSERIAL PRIMARY KEY,
  task_id UUID NOT NULL REFERENCES baye_controlled_tasks(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL CHECK (sequence BETWEEN 1 AND 20),
  nonce TEXT NOT NULL UNIQUE CHECK (length(nonce) BETWEEN 16 AND 128),
  stage TEXT NOT NULL CHECK (stage IN ('queued','review-pending','blocked','cancelled')),
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  occurred_at TIMESTAMPTZ NOT NULL,
  previous_hmac TEXT NOT NULL CHECK (previous_hmac ~ '^[a-f0-9]{64}$'),
  event_hmac TEXT NOT NULL CHECK (event_hmac ~ '^[a-f0-9]{64}$'),
  UNIQUE(task_id, sequence)
);
CREATE INDEX IF NOT EXISTS baye_controlled_task_events_task_idx
  ON baye_controlled_task_events(task_id, sequence);
COMMIT;
