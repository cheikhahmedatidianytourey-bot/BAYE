import test from 'node:test';
import assert from 'node:assert/strict';
import { createMediaJobStore } from './media-job-store.js';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';
const JOB_ID = '33333333-3333-4333-8333-333333333333';

function fakePool() {
  const calls = [];
  let currentStatus = 'submitting';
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
      if (/UPDATE baye_media_jobs SET provider_request_id/.test(sql)) {
        if (values[1] !== ACCOUNT_A || currentStatus !== 'submitting') return { rows: [] };
        currentStatus = 'queued';
        return { rows: [{ ...row, provider_request_id: values[2], status: currentStatus }] };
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
