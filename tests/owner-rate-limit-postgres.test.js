import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { createPostgresOwnerRateLimiter } from '../server/owner-rate-limit-store.js';

const databaseUrl = process.env.DATABASE_URL;

function createTestPool(max) {
  const url = new URL(databaseUrl);
  const config = process.env.PGHOST
    ? {
        user: process.env.PGUSER || decodeURIComponent(url.username),
        password: process.env.PGPASSWORD || decodeURIComponent(url.password),
        database: process.env.PGDATABASE || decodeURIComponent(url.pathname.slice(1)),
        host: process.env.PGHOST,
        port: Number(process.env.PGPORT || url.port || 5432),
        max,
      }
    : { connectionString: databaseUrl, max };

  return new Pool(config);
}

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('PostgreSQL rate limiter counts concurrent OWNER attempts atomically across requests', {
  skip: !databaseUrl ? 'DATABASE_URL is not configured' : false,
}, async () => {
  const pool = createTestPool(16);
  const address = '2001:db8::' + crypto.randomUUID();
  const bucketKey = crypto.createHash('sha256')
    .update('baye-owner-webauthn:' + address, 'utf8')
    .digest('hex');
  const middleware = createPostgresOwnerRateLimiter({ pool, windowMs: 300_000, max: 8 });

  try {
    const attempts = await Promise.all(Array.from({ length: 32 }, async () => {
      const res = responseRecorder();
      let advanced = false;
      await middleware({ ip: address }, res, () => { advanced = true; });
      return { statusCode: res.statusCode, advanced, headers: res.headers };
    }));

    assert.equal(attempts.filter((item) => item.advanced).length, 8,
      'only the first eight concurrent attempts may pass');
    assert.equal(attempts.filter((item) => item.statusCode === 429).length, 24,
      'all attempts above the shared limit must be rejected');
    assert.equal(attempts.filter((item) => item.statusCode === 503).length, 0,
      'database-backed requests must not fail closed unexpectedly');

    const saved = await pool.query(
      'SELECT hits FROM baye_owner_rate_limits WHERE bucket_key = $1',
      [bucketKey],
    );
    assert.equal(saved.rows.length, 1);
    assert.equal(Number(saved.rows[0].hits), 32,
      'PostgreSQL must persist every concurrent attempt exactly once');
  } finally {
    await pool.query('DELETE FROM baye_owner_rate_limits WHERE bucket_key = $1', [bucketKey]);
    await pool.end();
  }
});
