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
  const nativeFetch = globalThis.fetch;
  const providerCalls = [];
  const fixtures = [];
  let server;

  try {
    process.env.FAL_KEY = 'test-only-fal-key-never-sent-to-a-real-provider';
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url;
      if (url.startsWith('https://queue.fal.run/')) {
        providerCalls.push({ url, method: init.method || 'GET' });
        if (init.method === 'POST') {
          return Response.json({ request_id: 'fal_mock_' + providerCalls.length });
        }
        return Response.json({ status: 'IN_PROGRESS' });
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

    async function request(path, { token, method = 'GET', body, ip = '198.51.100.10' } = {}) {
      const headers = { 'X-Forwarded-For': ip };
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

    const proAccepted = await request('/api/media/generate', {
      method: 'POST', token: pro.token, body: videoRequest, ip: '198.51.100.15',
    });
    assert.equal(proAccepted.status, 202, 'verified PRO account may submit video');
    assert.match(proAccepted.body.job_id, /^[0-9a-f-]{36}$/i);
    assert.equal(proAccepted.body.status_url, '/api/media/status?type=video&job_id=' + proAccepted.body.job_id);
    assert.equal(proAccepted.body.status, 'queued');
    assert.equal(providerCalls.length, 1);

    const ultraAccepted = await request('/api/media/generate', {
      method: 'POST', token: ultra.token, body: videoRequest, ip: '198.51.100.16',
    });
    assert.equal(ultraAccepted.status, 202, 'verified ULTRA account may submit video');
    assert.equal(providerCalls.length, 2);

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
  } finally {
    globalThis.fetch = nativeFetch;
    if (previousFalKey === undefined) delete process.env.FAL_KEY;
    else process.env.FAL_KEY = previousFalKey;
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
