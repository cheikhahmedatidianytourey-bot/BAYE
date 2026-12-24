import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { Pool } from 'pg';
import { app, closeGatewayResources } from './index.js';
import { hashToken } from './account-quota-store.js';

const enabled = typeof process.env.DATABASE_URL === 'string' && process.env.DATABASE_URL.length > 0;

test('Motion HTTP security: authentication, plan matrix and cross-account job isolation', { skip: !enabled }, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const previousFalKey = process.env.FAL_KEY;
  const previousCloudflareAccount = process.env.CLOUDFLARE_ACCOUNT_ID;
  const previousCloudflareToken = process.env.CLOUDFLARE_API_TOKEN;
  const nativeFetch = globalThis.fetch;
  const providerCalls = [];
  const imageCalls = [];
  let falSubmissionMode = 'success';
  let falStatusMode = 'IN_PROGRESS';
  let falResultMode = 'success';
  const fixtures = [];
  let server;

  try {
    process.env.FAL_KEY = 'test-only-fal-key-never-sent-to-a-real-provider';
    process.env.CLOUDFLARE_ACCOUNT_ID = 'test-only-cloudflare-account';
    process.env.CLOUDFLARE_API_TOKEN = 'test-only-cloudflare-token-never-sent';
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.startsWith('https://api.cloudflare.com/client/v4/accounts/')) {
        imageCalls.push({ url, method: init.method || 'GET' });
        return Response.json({ success: true, result: { image: 'YWJj' } });
      }
      if (url.startsWith('https://queue.fal.run/')) {
        providerCalls.push({ url, method: init.method || 'GET' });
        if (init.method === 'POST') {
          if (falSubmissionMode === 'reject') return Response.json({ detail: 'synthetic rejection' }, { status: 422 });
          if (falSubmissionMode === 'ambiguous_5xx') return Response.json({ detail: 'synthetic upstream failure after possible acceptance' }, { status: 503 });
          if (falSubmissionMode === 'timeout') throw Object.assign(new Error('synthetic network timeout'), { code: 'ETIMEDOUT' });
          if (falSubmissionMode === 'missing_request_id') return Response.json({ accepted: true });
          return Response.json({ request_id: 'fal_mock_' + providerCalls.length });
        }
        if (url.endsWith('/status')) return Response.json({ status: falStatusMode });
        if (falResultMode === 'error') return Response.json({ detail: 'synthetic model result failure' }, { status: 422 });
        return Response.json({ video: { url: 'https://example.test/mock-video.mp4' } });
      }
      return nativeFetch(input, init);
    };

    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}`;

    async function createAccount(plan, suffix) {
      const sessionToken = crypto.randomBytes(32).toString('base64url');
      const accountResult = await pool.query(
        `INSERT INTO baye_accounts (token_hash, email, password_hash)
         VALUES ($1, $2, $3) RETURNING id`,
        [crypto.randomBytes(32).toString('hex'), `motion-${suffix}-${crypto.randomUUID()}@example.test`, 'test-only-password-hash'],
      );
      const accountId = accountResult.rows[0].id;
      fixtures.push(accountId);
      await pool.query(
        'INSERT INTO baye_account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'1 hour\')',
        [hashToken(sessionToken), accountId],
      );

      if (plan !== 'free') {
        const amount = { plus: 1000, pro: 2500, ultra: 5000 }[plan];
        const subscription = await pool.query(
          `INSERT INTO baye_subscriptions
           (account_id, plan_id, status, billing_country, currency, price_amount_minor,
            billing_interval, started_at, current_period_start, current_period_end)
           VALUES ($1, $2, 'active', 'SN', 'XOF', $3, 'month',
                   NOW(), NOW() - INTERVAL '1 day', NOW() + INTERVAL '30 days')
           RETURNING id`,
          [accountId, plan, amount],
        );
        await pool.query(
          `INSERT INTO baye_payment_transactions
           (account_id, subscription_id, provider, provider_transaction_id, idempotency_key,
            amount_minor, currency, status, verified_at)
           VALUES ($1, $2, 'test', $3, $4, $5, 'XOF', 'succeeded', NOW())`,
          [accountId, subscription.rows[0].id, 'test_' + crypto.randomUUID().replaceAll('-', ''),
            'motion-test:' + crypto.randomUUID(), amount],
        );
      }
      return { accountId, token: sessionToken, plan };
    }

    const free = await createAccount('free', 'free');
    const plus = await createAccount('plus', 'plus');
    const pro = await createAccount('pro', 'pro');
    const ultra = await createAccount('ultra', 'ultra');

    async function request(path, { token, method = 'GET', body, ip = '198.51.100.10', idempotencyKey } = {}) {
      const headers = { 'X-Forwarded-For': ip };
      if (method === 'POST' && path === '/api/media/generate' && body?.type === 'video') headers['Idempotency-Key'] = idempotencyKey || crypto.randomUUID();
      if (token) headers.Authorization = `Bearer ${token}`;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const response = await nativeFetch(baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    }

    const videoRequest = { prompt: 'BAYE isolated HTTP test clip', type: 'video' };

    await pool.query(
      "UPDATE baye_payment_transactions SET verified_at = NOW() - INTERVAL '10 days' WHERE account_id = $1",
      [pro.accountId],
    );
    const stalePeriodPayment = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.109',
    });
    assert.equal(stalePeriodPayment.status, 429,
      'a verified payment from before the current subscription period must not authorize video');
    assert.equal(providerCalls.length, 0,
      'a stale-period payment must be rejected before contacting fal.ai');
    await pool.query(
      'UPDATE baye_payment_transactions SET verified_at = NOW() WHERE account_id = $1',
      [pro.accountId],
    );

    assert.equal((await request('/api/media/generate', {
      method: 'POST', body: videoRequest, ip: '198.51.100.11',
    })).status, 401, 'anonymous video submission must be rejected');
    assert.equal((await request('/api/media/generate', {
      method: 'POST', token: 'invalid-session-token-that-is-long-enough-to-be-checked',
      body: videoRequest, ip: '198.51.100.12',
    })).status, 401, 'invalid session must be rejected');

    const freeDenied = await request('/api/media/generate', {
      method: 'POST', token: free.token, body: videoRequest, ip: '198.51.100.13',
    });
    assert.equal(freeDenied.status, 429, 'FREE video quota must deny generation');
    assert.equal(freeDenied.body.quota?.reason, 'feature_not_included');

    const plusDenied = await request('/api/media/generate', {
      method: 'POST', token: plus.token, body: videoRequest, ip: '198.51.100.14',
    });
    assert.equal(plusDenied.status, 429, 'PLUS video quota must deny generation');
    assert.equal(plusDenied.body.quota?.reason, 'feature_not_included');
    assert.equal(providerCalls.length, 0, 'no provider call may occur for anonymous, invalid, FREE or PLUS requests');

    const proIdempotencyKey = crypto.randomUUID();
    const proAccepted = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.15', idempotencyKey: proIdempotencyKey,
    });
    assert.equal(proAccepted.status, 202, 'verified PRO account may submit video');
    assert.match(proAccepted.body.job_id, /^[0-9a-f-]{36}$/i);
    assert.equal(proAccepted.body.status_url, '/api/media/status?type=video&job_id=' + proAccepted.body.job_id);
    assert.equal(proAccepted.body.status, 'queued');
    assert.equal(providerCalls.length, 1);

    const duplicatePro = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.151',
      idempotencyKey: proIdempotencyKey,
    });
    assert.equal(duplicatePro.status, 202);
    assert.equal(duplicatePro.body.duplicate, true);
    assert.equal(duplicatePro.body.job_id, proAccepted.body.job_id,
      'same key and same payload must return the original BAYE job');
    assert.equal(providerCalls.length, 1, 'duplicate submission must not call fal.ai again');

    const conflictingPro = await request('/api/media/generate', {
      method: 'POST', token: pro.token,
      body: { ...videoRequest, prompt: 'different payload under same key' },
      ip: '198.51.100.152', idempotencyKey: proIdempotencyKey,
    });
    assert.equal(conflictingPro.status, 409);
    assert.equal(conflictingPro.body.code, 'MEDIA_IDEMPOTENCY_CONFLICT');
    assert.equal(providerCalls.length, 1, 'idempotency payload conflict must not call fal.ai');

    const concurrentKey = crypto.randomUUID();
    const callsBeforeConcurrent = providerCalls.length;
    const concurrent = await Promise.all([
      request('/api/media/generate', { method: 'POST', token: pro.token, body: { ...videoRequest, prompt: 'concurrent request' }, idempotencyKey: concurrentKey, ip: '198.51.100.153' }),
      request('/api/media/generate', { method: 'POST', token: pro.token, body: { ...videoRequest, prompt: 'concurrent request' }, idempotencyKey: concurrentKey, ip: '198.51.100.154' }),
    ]);
    assert.deepEqual(concurrent.map(item => item.status), [202, 202]);
    assert.equal(concurrent[0].body.job_id, concurrent[1].body.job_id,
      'concurrent duplicate requests must converge on one BAYE job');
    assert.equal(providerCalls.length, callsBeforeConcurrent + 1,
      'concurrent duplicate requests must produce exactly one provider submission');
    const quotaAfterDuplicates = await pool.query(
      `SELECT used FROM baye_usage_ledger
       WHERE account_id = $1 AND period_month = $2::date AND usage_type = 'video'`,
      [pro.accountId, new Date().toISOString().slice(0, 7) + '-01'],
    );
    assert.equal(Number(quotaAfterDuplicates.rows[0]?.used || 0), 2,
      'duplicate and concurrent requests must consume only one quota unit per unique key');

    const ultraAccepted = await request('/api/media/generate', {
      method: 'POST', token: ultra.token, body: videoRequest, ip: '198.51.100.16',
    });
    assert.equal(ultraAccepted.status, 202, 'verified ULTRA account may submit video');
    assert.equal(providerCalls.length, 3);

    const callsBeforeForeignRead = providerCalls.length;
    const foreignRead = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(proAccepted.body.job_id),
      { token: ultra.token, ip: '198.51.100.17' },
    );
    assert.equal(foreignRead.status, 404, 'account B must not discover account A job');
    assert.equal(providerCalls.length, callsBeforeForeignRead,
      'foreign job access must be rejected before any provider status request');

    const anonymousRead = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(proAccepted.body.job_id),
      { ip: '198.51.100.18' },
    );
    assert.equal(anonymousRead.status, 401, 'anonymous status lookup must be rejected');

    const invalidRead = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(proAccepted.body.job_id),
      { token: 'invalid-session-token-that-is-long-enough-to-be-checked', ip: '198.51.100.19' },
    );
    assert.equal(invalidRead.status, 401, 'invalid session status lookup must be rejected');

    const ownerRead = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(proAccepted.body.job_id),
      { token: pro.token, ip: '198.51.100.20' },
    );
    assert.equal(ownerRead.status, 200, 'job owner may read its own provider status');
    assert.equal(ownerRead.body.status, 'in_progress');
    assert.equal(providerCalls.length, callsBeforeForeignRead + 1,
      'only the owner status lookup may contact the provider');

    const terminalCompletedJobId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO baye_media_jobs
       (id, account_id, media_type, provider, provider_request_id, model, plan_id, status)
       VALUES ($1, $2, 'video', 'fal', 'fal_terminal_completed', 'fal-ai/kling-video/v2.1/standard/text-to-video', 'pro', 'completed')`,
      [terminalCompletedJobId, pro.accountId],
    );
    falStatusMode = 'IN_PROGRESS';
    const staleProviderStatus = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(terminalCompletedJobId),
      { token: pro.token, ip: '198.51.100.201' },
    );
    assert.equal(staleProviderStatus.status, 200);
    assert.equal(staleProviderStatus.body.status, 'completed',
      'a stale provider IN_PROGRESS response must not regress a terminal BAYE completed job');
    const persistedCompleted = await pool.query(
      'SELECT status FROM baye_media_jobs WHERE id = $1 AND account_id = $2',
      [terminalCompletedJobId, pro.accountId],
    );
    assert.equal(persistedCompleted.rows[0]?.status, 'completed');

    const terminalFailedJobId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO baye_media_jobs
       (id, account_id, media_type, provider, provider_request_id, model, plan_id, status)
       VALUES ($1, $2, 'video', 'fal', 'fal_terminal_failed', 'fal-ai/kling-video/v2.1/standard/text-to-video', 'pro', 'failed')`,
      [terminalFailedJobId, pro.accountId],
    );
    falStatusMode = 'COMPLETED';
    const staleCompletedProviderStatus = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(terminalFailedJobId),
      { token: pro.token, ip: '198.51.100.202' },
    );
    assert.equal(staleCompletedProviderStatus.status, 200);
    assert.equal(staleCompletedProviderStatus.body.status, 'failed',
      'a provider COMPLETED response must not override a terminal BAYE failed job');
    const persistedFailed = await pool.query(
      'SELECT status FROM baye_media_jobs WHERE id = $1 AND account_id = $2',
      [terminalFailedJobId, pro.accountId],
    );
    assert.equal(persistedFailed.rows[0]?.status, 'failed');

    const resultRecoveryJobId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO baye_media_jobs
       (id, account_id, media_type, provider, provider_request_id, model, plan_id, status)
       VALUES ($1, $2, 'video', 'fal', 'fal_result_recovery', 'fal-ai/kling-video/v2.1/standard/text-to-video', 'pro', 'in_progress')`,
      [resultRecoveryJobId, pro.accountId],
    );
    falStatusMode = 'COMPLETED';
    falResultMode = 'error';
    const unconfirmedResult = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(resultRecoveryJobId),
      { token: pro.token, ip: '198.51.100.203' },
    );
    assert.equal(unconfirmedResult.status, 502);
    assert.equal(unconfirmedResult.body.code, 'MEDIA_RESULT_UNCONFIRMED');
    assert.equal(unconfirmedResult.body.status, 'unknown',
      'a completed queue state without a retrievable result must not be reported as a confirmed completion');
    const persistedUnconfirmed = await pool.query(
      'SELECT status FROM baye_media_jobs WHERE id = $1 AND account_id = $2',
      [resultRecoveryJobId, pro.accountId],
    );
    assert.equal(persistedUnconfirmed.rows[0]?.status, 'unknown');

    falResultMode = 'success';
    const recoveredResult = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(resultRecoveryJobId),
      { token: pro.token, ip: '198.51.100.204' },
    );
    assert.equal(recoveredResult.status, 200);
    assert.equal(recoveredResult.body.status, 'completed');
    assert.equal(recoveredResult.body.result.video.url, 'https://example.test/mock-video.mp4');
    falStatusMode = 'IN_PROGRESS';
    falResultMode = 'success';

    const callsBeforeRecentJobs = providerCalls.length;
    const recentOwnerJobs = await request('/api/media/jobs?limit=10', {
      token: pro.token, ip: '198.51.100.21',
    });
    assert.equal(recentOwnerJobs.status, 200);
    assert.ok(recentOwnerJobs.body.items.some(item => item.job_id === proAccepted.body.job_id));
    assert.equal(Object.hasOwn(recentOwnerJobs.body.items[0] || {}, 'provider_request_id'), false,
      'provider identifiers must never be exposed by the recent-jobs API');
    const recentForeignJobs = await request('/api/media/jobs?limit=10', {
      token: ultra.token, ip: '198.51.100.22',
    });
    assert.equal(recentForeignJobs.status, 200);
    assert.equal(recentForeignJobs.body.items.some(item => item.job_id === proAccepted.body.job_id), false,
      'recent-jobs API must not reveal another account jobs');
    assert.equal(providerCalls.length, callsBeforeRecentJobs,
      'listing recent jobs must not contact the provider');
    assert.equal((await request('/api/media/jobs', { ip: '198.51.100.23' })).status, 401,
      'recent jobs require an authenticated account');

    async function videoUsage(accountId) {
      const result = await pool.query(
        `SELECT used FROM baye_usage_ledger
         WHERE account_id = $1 AND period_month = $2::date AND usage_type = 'video'`,
        [accountId, new Date().toISOString().slice(0, 7) + '-01'],
      );
      return Number(result.rows[0]?.used || 0);
    }
    async function waitForVideoUsage(accountId, expected) {
      for (let attempt = 0; attempt < 30; attempt += 1) {
        if (await videoUsage(accountId) === expected) return;
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(await videoUsage(accountId), expected, 'video quota counter must reach expected value');
    }

    falSubmissionMode = 'reject';
    const rejectedSubmission = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.25',
    });
    assert.equal(rejectedSubmission.status, 502);
    assert.equal(rejectedSubmission.body.code, 'MEDIA_PROVIDER_REJECTED');
    await waitForVideoUsage(pro.accountId, 2);
    const rejectedJob = await pool.query(
      `SELECT status FROM baye_media_jobs WHERE account_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [pro.accountId],
    );
    assert.equal(rejectedJob.rows[0]?.status, 'failed', 'explicit provider rejection must mark the job failed');

    falSubmissionMode = 'timeout';
    const timedOutSubmission = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.26',
    });
    assert.equal(timedOutSubmission.status, 502);
    assert.equal(timedOutSubmission.body.code, 'MEDIA_SUBMISSION_UNKNOWN');
    assert.equal(timedOutSubmission.body.status, 'unknown');
    assert.match(timedOutSubmission.body.job_id, /^[0-9a-f-]{36}$/i);
    await waitForVideoUsage(pro.accountId, 3);
    const callsBeforeUnknownRead = providerCalls.length;
    const unknownStatus = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(timedOutSubmission.body.job_id),
      { token: pro.token, ip: '198.51.100.27' },
    );
    assert.equal(unknownStatus.status, 200);
    assert.equal(unknownStatus.body.status, 'unknown');
    assert.equal(providerCalls.length, callsBeforeUnknownRead,
      'an unknown job without provider id must never trigger an arbitrary provider lookup');

    falSubmissionMode = 'ambiguous_5xx';
    const ambiguous5xx = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.30',
    });
    assert.equal(ambiguous5xx.status, 502);
    assert.equal(ambiguous5xx.body.code, 'MEDIA_SUBMISSION_UNKNOWN');
    assert.equal(ambiguous5xx.body.status, 'unknown');
    assert.match(ambiguous5xx.body.job_id, /^[0-9a-f-]{36}$/i);
    await waitForVideoUsage(pro.accountId, 4);
    const ambiguousJob = await pool.query(
      'SELECT status, quota_refunded FROM baye_media_jobs WHERE id = $1 AND account_id = $2',
      [ambiguous5xx.body.job_id, pro.accountId],
    );
    assert.equal(ambiguousJob.rows[0]?.status, 'unknown');
    assert.equal(ambiguousJob.rows[0]?.quota_refunded, false,
      'an ambiguous provider 5xx must retain the reserved quota');
    falSubmissionMode = 'success';

    const interruptedJobId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO baye_media_jobs
       (id, account_id, media_type, provider, model, plan_id, status)
       VALUES ($1, $2, 'video', 'fal', 'fal-ai/kling-video/v2.1/standard/text-to-video', 'pro', 'submitting')`,
      [interruptedJobId, pro.accountId],
    );
    const interruptedRead = await request(
      '/api/media/status?type=video&job_id=' + encodeURIComponent(interruptedJobId),
      { token: pro.token, ip: '198.51.100.29' },
    );
    assert.equal(interruptedRead.status, 200);
    assert.equal(interruptedRead.body.status, 'unknown',
      'a process interruption after local job creation must not be presented as a confirmed failure');
    const recoveredLocalState = await pool.query(
      'SELECT status FROM baye_media_jobs WHERE id = $1 AND account_id = $2',
      [interruptedJobId, pro.accountId],
    );
    assert.equal(recoveredLocalState.rows[0]?.status, 'unknown');

    falSubmissionMode = 'missing_request_id';
    const acceptedWithoutId = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.28',
    });
    assert.equal(acceptedWithoutId.status, 502);
    assert.equal(acceptedWithoutId.body.code, 'MEDIA_SUBMISSION_UNKNOWN');
    assert.equal(acceptedWithoutId.body.status, 'unknown');
    await waitForVideoUsage(pro.accountId, 5);
    falSubmissionMode = 'success';

    const period = new Date().toISOString().slice(0, 7) + '-01';
    await pool.query(
      `INSERT INTO baye_usage_ledger (account_id, period_month, usage_type, used)
       VALUES ($1, $2::date, 'video', 20)
       ON CONFLICT (account_id, period_month, usage_type)
       DO UPDATE SET used = EXCLUDED.used, updated_at = NOW()`,
      [pro.accountId, period],
    );
    await pool.query(
      `INSERT INTO baye_usage_ledger (account_id, period_month, usage_type, used)
       VALUES ($1, $2::date, 'video', 100)
       ON CONFLICT (account_id, period_month, usage_type)
       DO UPDATE SET used = EXCLUDED.used, updated_at = NOW()`,
      [ultra.accountId, period],
    );
    const callsAtVideoLimit = providerCalls.length;
    const proExhausted = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.21',
    });
    assert.equal(proExhausted.status, 429, 'PRO must be denied after 20 video jobs');
    assert.equal(proExhausted.body.quota?.reason, 'quota_exceeded');
    assert.equal(proExhausted.body.quota?.used, 20);
    const ultraExhausted = await request('/api/media/generate', {
      method: 'POST', token: ultra.token, body: videoRequest, ip: '198.51.100.22',
    });
    assert.equal(ultraExhausted.status, 429, 'ULTRA must be denied after 100 video jobs');
    assert.equal(ultraExhausted.body.quota?.reason, 'quota_exceeded');
    assert.equal(ultraExhausted.body.quota?.used, 100);
    assert.equal(providerCalls.length, callsAtVideoLimit,
      'exhausted video quotas must be rejected before any fal.ai request');

    const imageSuccess = await request('/api/media/generate', {
      method: 'POST', token: pro.token,
      body: { prompt: 'BAYE image regression test', type: 'image' },
      ip: '198.51.100.23',
    });
    assert.equal(imageSuccess.status, 200, 'image generation must remain available independently of exhausted video quota');
    assert.equal(imageSuccess.body.status, 'COMPLETED');
    assert.equal(imageSuccess.body.result.images[0].url, 'data:image/jpeg;base64,YWJj');
    assert.equal(imageCalls.length, 1, 'image path must call only the Cloudflare mock');
    assert.equal(providerCalls.length, callsAtVideoLimit, 'image generation must not call the video provider');

    await pool.query(
      `INSERT INTO baye_usage_ledger (account_id, period_month, usage_type, used)
       VALUES ($1, $2::date, 'image', 100)
       ON CONFLICT (account_id, period_month, usage_type)
       DO UPDATE SET used = EXCLUDED.used, updated_at = NOW()`,
      [pro.accountId, period],
    );
    const imageCallsAtLimit = imageCalls.length;
    const imageExhausted = await request('/api/media/generate', {
      method: 'POST', token: pro.token,
      body: { prompt: 'BAYE image quota limit test', type: 'image' },
      ip: '198.51.100.24',
    });
    assert.equal(imageExhausted.status, 429, 'image quota must still be enforced independently');
    assert.equal(imageExhausted.body.quota?.reason, 'quota_exceeded');
    assert.equal(imageExhausted.body.quota?.used, 100);
    assert.equal(imageCalls.length, imageCallsAtLimit,
      'exhausted image quota must be rejected before Cloudflare is contacted');
  } finally {
    globalThis.fetch = nativeFetch;
    if (previousFalKey === undefined) delete process.env.FAL_KEY;
    else process.env.FAL_KEY = previousFalKey;
    if (previousCloudflareAccount === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
    else process.env.CLOUDFLARE_ACCOUNT_ID = previousCloudflareAccount;
    if (previousCloudflareToken === undefined) delete process.env.CLOUDFLARE_API_TOKEN;
    else process.env.CLOUDFLARE_API_TOKEN = previousCloudflareToken;
    if (fixtures.length) {
      await pool.query('DELETE FROM baye_media_jobs WHERE account_id = ANY($1::uuid[])', [fixtures]);
      await pool.query('DELETE FROM baye_payment_transactions WHERE account_id = ANY($1::uuid[])', [fixtures]);
      await pool.query('DELETE FROM baye_subscriptions WHERE account_id = ANY($1::uuid[])', [fixtures]);
      await pool.query('DELETE FROM baye_usage_ledger WHERE account_id = ANY($1::uuid[])', [fixtures]);
      await pool.query('DELETE FROM baye_account_sessions WHERE account_id = ANY($1::uuid[])', [fixtures]);
      await pool.query('DELETE FROM baye_accounts WHERE id = ANY($1::uuid[])', [fixtures]);
    }
    if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await pool.end();
    await closeGatewayResources();
  }
});
