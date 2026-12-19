import crypto from 'node:crypto';

const ALLOWED = new Set(['dataset-validation', 'model-evaluation-plan', 'resource-inspection']);
const TRANSITIONS = {
  queued: new Set(['review-pending', 'blocked', 'cancelled']),
  'review-pending': new Set(['blocked', 'cancelled']),
  blocked: new Set(),
  cancelled: new Set(),
};
const GENESIS = '0'.repeat(64);
const clone = (value) => JSON.parse(JSON.stringify(value));

function validNonce(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value);
}
function canonicalEvent({ taskId, sequence, nonce, stage, note, occurredAt, previousHmac }) {
  return JSON.stringify({ taskId, sequence, nonce, stage, note, occurredAt, previousHmac });
}
function signEvent(secret, event) {
  return crypto.createHmac('sha256', secret).update(canonicalEvent(event), 'utf8').digest('hex');
}
function verifyEvents(secret, taskId, events) {
  let previousHmac = GENESIS;
  let valid = true;
  for (let index = 0; index < events.length; index += 1) {
    const source = events[index];
    const occurredAt = new Date(source.occurred_at).toISOString();
    const event = {
      taskId, sequence: Number(source.sequence), nonce: source.nonce, stage: source.stage,
      note: source.note, occurredAt, previousHmac: source.previous_hmac,
    };
    const expected = signEvent(secret, event);
    const stored = typeof source.event_hmac === 'string' ? source.event_hmac : '';
    const matches = /^[a-f0-9]{64}$/.test(stored)
      && crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(stored, 'hex'));
    if (Number(source.sequence) !== index + 1 || source.previous_hmac !== previousHmac || !matches) valid = false;
    previousHmac = stored;
  }
  return { verified: valid && events.length > 0, eventCount: events.length, algorithm: 'HMAC-SHA256' };
}
function mapTask(row, events = [], secret) {
  if (!row) return null;
  return {
    id: row.id, taskType: row.task_type, reference: row.reference, stage: row.stage,
    createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
    events: events.map((event) => ({
      sequence: event.sequence, stage: event.stage, note: event.note,
      at: new Date(event.occurred_at).toISOString(), nonce: event.nonce,
      previousHmac: event.previous_hmac, hmac: event.event_hmac,
    })),
    integrity: verifyEvents(secret, row.id, events),
    executionEnabled: false, payloadExecution: false,
  };
}

export function createDurableControlledTaskQueue({ pool, hmacSecret, clock = () => new Date(), idFactory = () => crypto.randomUUID() } = {}) {
  if (!pool || typeof pool.connect !== 'function') throw new TypeError('PostgreSQL pool with connect() required.');
  if (typeof hmacSecret !== 'string' || Buffer.byteLength(hmacSecret, 'utf8') < 32) {
    throw new TypeError('BAYE task queue HMAC secret must contain at least 32 bytes.');
  }

  async function withTransaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function eventsFor(client, taskId) {
    const result = await client.query(
      'SELECT sequence, nonce, stage, note, occurred_at, previous_hmac, event_hmac FROM baye_controlled_task_events WHERE task_id = $1 ORDER BY sequence',
      [taskId],
    );
    return result.rows;
  }

  async function enqueue(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || !ALLOWED.has(input.taskType) || typeof input.reference !== 'string'
      || !input.reference.trim() || input.reference.length > 160 || !validNonce(input.nonce)) {
      return { status: 'rejected', error: 'Allowlisted task metadata, bounded reference and unique nonce required.' };
    }
    return withTransaction(async (client) => {
      const duplicate = await client.query(
        'SELECT task_id, sequence, stage, note, occurred_at, previous_hmac, event_hmac FROM baye_controlled_task_events WHERE nonce = $1',
        [input.nonce],
      );
      if (duplicate.rows.length) return { status: 'conflict', error: 'Nonce already used.' };
      const id = idFactory();
      const now = clock().toISOString();
      const event = { taskId: id, sequence: 1, nonce: input.nonce, stage: 'queued', note: '', occurredAt: now, previousHmac: GENESIS };
      const hmac = signEvent(hmacSecret, event);
      await client.query(
        'INSERT INTO baye_controlled_tasks(id, task_type, reference, stage, created_at, updated_at, event_count) VALUES ($1,$2,$3,$4,$5,$5,1)',
        [id, input.taskType, input.reference.trim(), 'queued', now],
      );
      await client.query(
        'INSERT INTO baye_controlled_task_events(task_id, sequence, nonce, stage, note, occurred_at, previous_hmac, event_hmac) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [id, 1, input.nonce, 'queued', '', now, GENESIS, hmac],
      );
      return { status: 'queued', task: mapTask({ id, task_type: input.taskType, reference: input.reference.trim(), stage: 'queued', created_at: now, updated_at: now }, [{ sequence: 1, nonce: input.nonce, stage: 'queued', note: '', occurred_at: now, previous_hmac: GENESIS, event_hmac: hmac }], hmacSecret), executionEnabled: false };
    });
  }

  async function transition(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)
      || typeof input.id !== 'string' || !validNonce(input.nonce)
      || !['review-pending', 'blocked', 'cancelled'].includes(input.stage)
      || (input.stage === 'blocked' && !(typeof input.note === 'string' && input.note.trim()))) {
      return { status: 'rejected', error: 'Valid task transition, nonce and block reason required.' };
    }
    const note = typeof input.note === 'string' ? input.note.trim().slice(0, 200) : '';
    return withTransaction(async (client) => {
      const duplicate = await client.query('SELECT task_id FROM baye_controlled_task_events WHERE nonce = $1', [input.nonce]);
      if (duplicate.rows.length) return { status: 'conflict', error: 'Nonce already used.' };
      const found = await client.query('SELECT id, task_type, reference, stage, created_at, updated_at, event_count FROM baye_controlled_tasks WHERE id = $1 FOR UPDATE', [input.id]);
      const row = found.rows[0];
      if (!row) return { status: 'not-found' };
      if (!TRANSITIONS[row.stage]?.has(input.stage)) return { status: 'blocked', error: 'Task stage transition is not permitted.' };
      if (row.event_count >= 20) return { status: 'capacity', error: 'Task event history limit reached.' };
      const prior = await client.query('SELECT event_hmac FROM baye_controlled_task_events WHERE task_id = $1 ORDER BY sequence DESC LIMIT 1', [input.id]);
      const previousHmac = prior.rows[0]?.event_hmac || GENESIS;
      const sequence = row.event_count + 1;
      const now = clock().toISOString();
      const event = { taskId: row.id, sequence, nonce: input.nonce, stage: input.stage, note, occurredAt: now, previousHmac };
      const hmac = signEvent(hmacSecret, event);
      await client.query('UPDATE baye_controlled_tasks SET stage = $2, updated_at = $3, event_count = $4 WHERE id = $1', [input.id, input.stage, now, sequence]);
      await client.query(
        'INSERT INTO baye_controlled_task_events(task_id, sequence, nonce, stage, note, occurred_at, previous_hmac, event_hmac) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [input.id, sequence, input.nonce, input.stage, note, now, previousHmac, hmac],
      );
      const updated = { ...row, stage: input.stage, updated_at: now, event_count: sequence };
      const events = await eventsFor(client, input.id);
      return { status: 'updated', task: mapTask(updated, events, hmacSecret), executionEnabled: false, payloadExecution: false };
    });
  }

  async function get(id) {
    const result = await pool.query('SELECT id, task_type, reference, stage, created_at, updated_at, event_count FROM baye_controlled_tasks WHERE id = $1', [id]);
    if (!result.rows[0]) return null;
    const events = await pool.query('SELECT sequence, nonce, stage, note, occurred_at, previous_hmac, event_hmac FROM baye_controlled_task_events WHERE task_id = $1 ORDER BY sequence', [id]);
    return mapTask(result.rows[0], events.rows, hmacSecret);
  }
  async function list(limit = 50) {
    const bounded = Math.max(1, Math.min(100, Number.isInteger(limit) ? limit : 50));
    const result = await pool.query('SELECT id, task_type, reference, stage, created_at, updated_at, event_count FROM baye_controlled_tasks ORDER BY created_at DESC LIMIT $1', [bounded]);
    const items = [];
    for (const row of result.rows) items.push(await get(row.id));
    return items.filter(Boolean);
  }
  async function status() {
    const result = await pool.query('SELECT COUNT(*)::int AS stored_tasks FROM baye_controlled_tasks');
    return { stage: 'postgresql-durable-hmac-metadata-queue', storedTasks: Number(result.rows[0]?.stored_tasks || 0), capacity: null, eventHistoryLimit: 20, allowlistedTaskTypes: [...ALLOWED], executionEnabled: false, payloadExecution: false, workerDispatchEnabled: false, trainingStarted: false, integrity: 'HMAC-SHA256 chained events; nonce uniqueness enforced by PostgreSQL', scope: 'durable metadata only; no task payload execution, worker dispatch or training' };
  }
  return Object.freeze({ enqueue, transition, get, list, status });
}
