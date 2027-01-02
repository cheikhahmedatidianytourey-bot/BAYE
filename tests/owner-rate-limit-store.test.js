import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createPostgresOwnerRateLimiter } from '../server/owner-rate-limit-store.js';

function responseRecorder() {
  return { statusCode: 200, headers: {}, body: null, setHeader(name, value) { this.headers[name] = value; }, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('OWNER rate limiter uses a hashed client key and a shared PostgreSQL atomic upsert', async () => {
  let sql = ''; let params;
  const pool = { async query(statement, values) { sql = statement; params = values; return { rows: [{ hits: 1, expires_at: new Date(Date.now() + 300_000).toISOString() }] }; } };
  const middleware = createPostgresOwnerRateLimiter({ pool });
  const res = responseRecorder(); let advanced = false;
  await middleware({ ip: '203.0.113.8' }, res, () => { advanced = true; });
  assert.equal(advanced, true);
  assert.match(sql, /INSERT INTO baye_owner_rate_limits/);
  assert.match(sql, /ON CONFLICT \(bucket_key\) DO UPDATE/);
  assert.match(sql, /baye_owner_rate_limits\.hits \+ 1/);
  assert.equal(params[0], crypto.createHash('sha256').update('baye-owner-webauthn:203.0.113.8').digest('hex'));
  assert.equal(params[1], 300_000);
  assert.equal(res.headers['RateLimit-Limit'], '8');
});

test('OWNER rate limiter rejects attempts above the shared maximum', async () => {
  const middleware = createPostgresOwnerRateLimiter({ pool: { query: async () => ({ rows: [{ hits: 9, expires_at: new Date(Date.now() + 120_000).toISOString() }] }) } });
  const res = responseRecorder(); let advanced = false;
  await middleware({ ip: '203.0.113.9' }, res, () => { advanced = true; });
  assert.equal(res.statusCode, 429); assert.equal(advanced, false); assert.ok(Number(res.headers['Retry-After']) >= 1);
});

test('OWNER rate limiter fails closed when PostgreSQL is unavailable', async () => {
  const middleware = createPostgresOwnerRateLimiter({ pool: { query: async () => { throw new Error('database unavailable'); } } });
  const res = responseRecorder(); let advanced = false;
  await middleware({ ip: '203.0.113.10' }, res, () => { advanced = true; });
  assert.equal(res.statusCode, 503); assert.equal(advanced, false);
});

test('OWNER rate limiter fails closed without a client address or database pool', async () => {
  for (const [pool, req] of [[null, { ip: '203.0.113.11' }], [{ query: async () => ({ rows: [] }) }, {}]]) {
    const middleware = createPostgresOwnerRateLimiter({ pool }); const res = responseRecorder(); let advanced = false;
    await middleware(req, res, () => { advanced = true; });
    assert.equal(res.statusCode, 503); assert.equal(advanced, false);
  }
});

test('OWNER rate limiter validates its configuration', () => {
  assert.throws(() => createPostgresOwnerRateLimiter({ windowMs: 1 }), /window/);
  assert.throws(() => createPostgresOwnerRateLimiter({ max: 0 }), /maximum/);
});