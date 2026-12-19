import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountQuotaStore, hashToken, hashPassword, verifyPassword } from '../server/account-quota-store.js';

test('account token hashing is deterministic and one-way', () => {
  const token = 'a'.repeat(48);
  assert.equal(hashToken(token), hashToken(token));
  assert.notEqual(hashToken(token), token);
  assert.match(hashToken(token), /^[a-f0-9]{64}$/);
});

test('password hashes use unique salts and verify safely', async () => {
  const first = await hashPassword('Correct-Horse-Battery-42');
  const second = await hashPassword('Correct-Horse-Battery-42');
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('Correct-Horse-Battery-42', first), true);
  assert.equal(await verifyPassword('incorrect-password', first), false);
});

test('registration rejects invalid email and short password before database access', async () => {
  let calls = 0;
  const store = createAccountQuotaStore({ pool: { query: async () => { calls += 1; return { rows: [] }; } } });
  await assert.rejects(store.register('not-an-email', 'Correct-Horse-Battery-42'), { status: 400 });
  await assert.rejects(store.register('user@example.com', 'short'), { status: 400 });
  assert.equal(calls, 0);
});

test('quota increment is atomic and bounded in PostgreSQL', async () => {
  let statement = '';
  let values = [];
  const pool = { query: async (sql, params) => {
    statement = sql;
    values = params;
    return { rows: [{ used: 3 }] };
  } };
  const store = createAccountQuotaStore({ pool });
  const result = await store.consumeQuota({ id: 'account-id', plan_id: 'free' }, 'image',
    { text: 30, image: 3, video: 0, agent: 3 });
  assert.equal(result.allowed, true);
  assert.equal(result.used, 3);
  assert.match(statement, /WHERE baye_usage_ledger\.used < \$4/);
  assert.equal(values[3], 3);
});

test('quota rejects unsupported types without touching the database', async () => {
  let calls = 0;
  const store = createAccountQuotaStore({ pool: { query: async () => { calls += 1; return { rows: [] }; } } });
  const result = await store.consumeQuota({ id: 'account-id', plan_id: 'free' }, 'unknown', {});
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'invalid_input');
  assert.equal(calls, 0);
});

test('failed account requests can release one consumed quota unit', async () => {
  let statement = '';
  let values = [];
  const store = createAccountQuotaStore({ pool: { query: async (sql, params) => {
    statement = sql;
    values = params;
    return { rows: [{ used: 0 }] };
  } } });
  const released = await store.releaseQuota({ id: 'account-id' }, 'image');
  assert.equal(released, true);
  assert.match(statement, /GREATEST\(used - 1, 0\)/);
  assert.match(statement, /used > 0/);
  assert.deepEqual(values.slice(0, 1), ['account-id']);
});
