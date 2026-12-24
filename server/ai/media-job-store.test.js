import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaJobStore } from './media-job-store.js';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const JOB_ID = '33333333-3333-4333-8333-333333333333';

function fakePool() {
  const calls = [];
  let currentStatus = 'submitting';
  let currentProviderRequestId = null;
  const allowed = {
    submitting: new Set(['queued', 'failed', 'unknown']),
    queued: new Set(['in_progress', 'completed', 'failed', 'unknown']),
    in_progress: new Set(['completed', 'failed', 'unknown']),
    unknown: new Set(['queued', 'in_progress', 'completed', 'failed']),
    completed: new Set(),
    failed: new Set(),
  };
  const row = {
    id: JOB_ID, account_id: ACCOUNT_A, media_type: 'video', provider: 'fal',
    provider_request_id: null, model: 'fal-ai/kling-video/v2.1/standard/text-to-video',
    plan_id: 'pro', status: 'submitting',
    created_at: new Date('2026-12-24T00:00:00Z'), updated_at: new Date('2026-12-24T00:00:00Z'),
  };
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      if (/INSERT INTO baye_media_jobs/.test(sql)) return { rows: [{ ...row }] };
      if (/UPDATE baye_media_jobs[\\s\\S]*SET provider_request_id/.test(sql)) {
        if (values[1] !== ACCOUNT_A
          || !['submitting', 'unknown'].includes(currentStatus)
          || (currentProviderRequestId !== null && currentProviderRequestId !== values[2])) return { rows: [] };
        currentProviderRequestId = values[2];
        if (currentStatus === 'submitting') currentStatus = 'queued';
        return { rows: [{ ...row, provider_request_id: currentProviderRequestId, status: currentStatus }] };
      }
      if (/SELECT[\s\S]*FROM baye_media_jobs WHERE id/.test(sql)) {
        return { rows: values[1] === ACCOUNT_A ? [{ ...row }] : [] };
      }
      if (/FROM baye_media_jobs[\s\S]*WHERE account_id = \$1/.test(sql)) {
        return { rows: values[0] === ACCOUNT_A ? [{ ...row }] : [] };
      }
      if (/UPDATE baye_media_jobs SET status/.test(sql)) {
        if (values[1] !== ACCOUNT_A || (values[2] !== currentStatus && !allowed[currentStatus]?.has(values[2]))) return { rows: [] };
        currentStatus = values[2];
        return { rows: [{ ...row, status: currentStatus }] };
      }
      throw new Error('Unexpected SQL in fake pool');
    },
  };
}

test('creates a pending video job for an authenticated paid account', async () => {
  const pool = fakePool();
  const store = createMediaJobStore({ pool, idFactory: () => JOB_ID });
  const job = await store.createPending({ accountId: ACCOUNT_A, planId: 'pro', model: 'fal-ai/kling-video/v2.1/standard/text-to-video' });
  assert.equal(job.id, JOB_ID);
  assert.equal(job.status, 'submitting');
  assert.equal(job.accountId, ACCOUNT_A);
  assert.equal(pool.calls.length, 1);
});

test('rejects free or malformed job creation before database write', async () => {
  const pool = fakePool();
  const store = createMediaJobStore({ pool, idFactory: () => JOB_ID });
  await assert.rejects(store.createPending({ accountId: ACCOUNT_A, planId: 'free', model: 'fal-ai/kling-video/v2.1/standard/text-to-video' }), TypeError);
  await assert.rejects(store.createPending({ accountId: 'not-a-uuid', planId: 'pro', model: 'fal-ai/kling-video/v2.1/standard/text-to-video' }), TypeError);
  assert.equal(pool.calls.length, 0);
});

test('job lookup is owner-scoped and never returns another account job', async () => {
  const pool = fakePool();
  const store = createMediaJobStore({ pool });
  assert.equal(await store.getOwned({ jobId: JOB_ID, accountId: ACCOUNT_B }), null);
  const own = await store.getOwned({ jobId: JOB_ID, accountId: ACCOUNT_A });
  assert.equal(own.accountId, ACCOUNT_A);
  assert.match(pool.calls[0].sql, /id = \$1 AND account_id = \$2/);
});

test('provider request id is attached only to the matching owner and valid job', async () => {
  const pool = fakePool();
  const store = createMediaJobStore({ pool });
  assert.equal(await store.attachProviderRequest({ jobId: JOB_ID, accountId: ACCOUNT_B, requestId: 'fal_123' }), null);
  assert.equal(await store.attachProviderRequest({ jobId: JOB_ID, accountId: ACCOUNT_A, requestId: 'invalid id!' }), null);
  const job = await store.attachProviderRequest({ jobId: JOB_ID, accountId: ACCOUNT_A, requestId: 'fal_123' });
  assert.equal(job.status, 'queued');
  assert.equal(job.providerRequestId, 'fal_123');
});

test('provider request id can be attached after an in-flight status check marks the job unknown', async () => {
  const pool = fakePool();
  const store = createMediaJobStore({ pool });

  const uncertain = await store.updateStatus({ jobId: JOB_ID, accountId: ACCOUNT_A, status: 'unknown' });
  assert.equal(uncertain.status, 'unknown');

  const attached = await store.attachProviderRequest({
    jobId: JOB_ID, accountId: ACCOUNT_A, requestId: 'fal_late_123',
  });
  assert.equal(attached.status, 'unknown',
    'late provider attachment must not falsely claim the provider job is queued');
  assert.equal(attached.providerRequestId, 'fal_late_123');

  assert.equal(await store.attachProviderRequest({
    jobId: JOB_ID, accountId: ACCOUNT_A, requestId: 'fal_different_456',
  }), null, 'a different provider request id must never overwrite the first one');

  const sql = pool.calls.find(call => /SET provider_request_id/.test(call.sql)).sql;
  assert.match(sql, /status IN \\('submitting', 'unknown'\\)/);
  assert.match(sql, /provider_request_id IS NULL OR provider_request_id = \\$3/);
});

test('status update is owner-scoped and accepts only known states', async () => {
  const pool = fakePool();
  const store = createMediaJobStore({ pool });
  assert.equal(await store.updateStatus({ jobId: JOB_ID, accountId: ACCOUNT_B, status: 'completed' }), null);
  assert.equal(await store.updateStatus({ jobId: JOB_ID, accountId: ACCOUNT_A, status: 'arbitrary' }), null);
  assert.equal((await store.updateStatus({ jobId: JOB_ID, accountId: ACCOUNT_A, status: 'queued' })).status, 'queued');
  assert.equal((await store.updateStatus({ jobId: JOB_ID, accountId: ACCOUNT_A, status: 'in_progress' })).status, 'in_progress');
  assert.equal((await store.updateStatus({ jobId: JOB_ID, accountId: ACCOUNT_A, status: 'completed' })).status, 'completed');
  assert.equal(await store.updateStatus({ jobId: JOB_ID, accountId: ACCOUNT_A, status: 'in_progress' }), null,
    'a stale provider poll must not move a completed job backwards');
  const updateSql = pool.calls.filter(call => /UPDATE baye_media_jobs SET status/.test(call.sql)).at(-1).sql;
  assert.match(updateSql, /status = 'submitting'/);
  assert.match(updateSql, /status = 'queued'/);
  assert.match(updateSql, /status = 'in_progress'/);
  assert.match(updateSql, /status = 'unknown'/);
});


test('recent jobs are strictly owner-scoped and limit is bounded', async () => {
  const pool = fakePool();
  const store = createMediaJobStore({ pool });
  assert.deepEqual(await store.listRecentOwned({ accountId: ACCOUNT_B }), []);
  const own = await store.listRecentOwned({ accountId: ACCOUNT_A, limit: 500 });
  assert.equal(own.length, 1);
  assert.equal(own[0].accountId, ACCOUNT_A);
  const query = pool.calls.at(-1);
  assert.deepEqual(query.values, [ACCOUNT_A, 50]);
  assert.match(query.sql, /WHERE account_id = \$1/);
  assert.match(query.sql, /ORDER BY created_at DESC, id DESC/);
  assert.deepEqual(await store.listRecentOwned({ accountId: 'invalid' }), []);
});


test('refund uses the persisted reservation month and is concurrency-safe', async () => {
  const state = { refunded: false, used: 2, periodMonth: new Date('2026-12-01T00:00:00.000Z'), refundUpdates: 0 };
  const calls = [];
  const pool = {
    async query() { throw new Error('releaseQuotaForJob must use a transaction client'); },
    async connect() {
      return {
        async query(sql, values) {
          calls.push({ sql, values });
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
          if (/UPDATE baye_media_jobs SET quota_refunded/.test(sql)) {
            if (values[0] !== JOB_ID || values[1] !== ACCOUNT_A || state.refunded) return { rows: [] };
            state.refunded = true;
            return { rows: [{ id: JOB_ID, period_month: state.periodMonth }] };
          }
          if (/UPDATE baye_usage_ledger SET used/.test(sql)) {
            assert.equal(values[0], ACCOUNT_A);
            assert.equal(new Date(values[1]).toISOString().slice(0, 10), '2026-12-01');
            state.used = Math.max(state.used - 1, 0);
            state.refundUpdates += 1;
            return { rows: [] };
          }
          throw new Error('Unexpected SQL: ' + sql);
        },
        release() {},
      };
    },
  };
  const store = createMediaJobStore({ pool });
  const outcomes = await Promise.all([
    store.releaseQuotaForJob({ jobId: JOB_ID, accountId: ACCOUNT_A }),
    store.releaseQuotaForJob({ jobId: JOB_ID, accountId: ACCOUNT_A }),
  ]);
  assert.deepEqual(outcomes.sort(), [false, true]);
  assert.equal(state.used, 1, 'the usage ledger is decremented exactly once');
  assert.equal(state.refundUpdates, 1);
  const refundSql = calls.find(call => /UPDATE baye_media_jobs SET quota_refunded/.test(call.sql)).sql;
  assert.match(refundSql, /RETURNING id, period_month/);
  assert.ok(!calls.some(call => /to_char\(created_at/.test(call.sql)),
    'refund must not recompute the month from created_at');
});

test('idempotent reservation persists the exact UTC quota month on the job', async () => {
  const calls = [];
  const pool = {
    async query() { throw new Error('reservation must use a transaction client'); },
    async connect() {
      return {
        async query(sql, values) {
          calls.push({ sql, values });
          if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
          if (/INSERT INTO baye_media_jobs/.test(sql)) {
            return { rows: [{
              id: JOB_ID, account_id: ACCOUNT_A, media_type: 'video', provider: 'fal',
              provider_request_id: null, model: 'fal-ai/kling-video/v2.1/standard/text-to-video',
              plan_id: 'pro', status: 'submitting',
              created_at: new Date('2026-12-24T12:00:00Z'), updated_at: new Date('2026-12-24T12:00:00Z'),
            }] };
          }
          if (/INSERT INTO baye_usage_ledger/.test(sql)) return { rows: [{ used: 1 }] };
          throw new Error('Unexpected SQL: ' + sql);
        },
        release() {},
      };
    },
  };
  const store = createMediaJobStore({ pool, idFactory: () => JOB_ID });
  const result = await store.reserveIdempotentPending({
    accountId: ACCOUNT_A, planId: 'pro', model: 'fal-ai/kling-video/v2.1/standard/text-to-video',
    idempotencyKey: '44444444-4444-4444-8444-444444444444',
    prompt: 'test prompt', videoLimit: 20,
  });
  assert.equal(result.outcome, 'created');
  const insert = calls.find(call => /INSERT INTO baye_media_jobs/.test(call.sql));
  assert.match(insert.sql, /payload_sha256, period_month/);
  assert.equal(insert.values[6], result.quota.period);
});
