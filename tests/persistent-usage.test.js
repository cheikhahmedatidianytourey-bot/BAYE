import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import {
  getPool,
  hashAccountToken,
  findAccountByToken,
  readAccountUsage,
  incrementAccountUsage,
  closePool
} from '../server/persistent-usage.js';

test('token hashing is deterministic and does not expose plaintext',()=>{
 const token='a'.repeat(48),digest=hashAccountToken(token);
 assert.equal(digest,hashAccountToken(token));
 assert.notEqual(digest,token);
 assert.match(digest,/^[a-f0-9]{64}$/);
});
test('rejects short and malformed tokens',()=>{
 assert.throws(()=>hashAccountToken('short'),/INVALID_ACCOUNT_TOKEN/);
 assert.throws(()=>hashAccountToken(null),/INVALID_ACCOUNT_TOKEN/);
});

test('PostgreSQL account lookup and monthly usage increments are durable and atomic', {
  skip: !process.env.DATABASE_URL
}, async () => {
  const pool = getPool();
  const token = randomBytes(32).toString('hex');
  const tokenHash = hashAccountToken(token);
  const period = '2026-11-01';
  let accountId;
  try {
    const created = await pool.query(
      'INSERT INTO baye_accounts(token_hash, plan_id) VALUES($1, $2) RETURNING id',
      [tokenHash, 'free']
    );
    accountId = created.rows[0].id;
    assert.deepEqual(await findAccountByToken(token), {
      id: accountId,
      plan_id: 'free'
    });
    assert.deepEqual(await readAccountUsage(accountId, period), {});
    const increments = await Promise.all(
      Array.from({ length: 12 }, () => incrementAccountUsage(accountId, 'text', period))
    );
    assert.equal(Math.max(...increments), 12);
    assert.equal(Math.min(...increments), 1);
    assert.deepEqual(await readAccountUsage(accountId, period), { text: 12 });
    assert.equal(await findAccountByToken('f'.repeat(64)), null);
  } finally {
    if (accountId) {
      await pool.query('DELETE FROM baye_accounts WHERE id=$1', [accountId]);
    }
    await closePool();
  }
});
