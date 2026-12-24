import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccountQuotaStore } from './account-quota-store.js';

const ACCOUNT_ID = '11111111-1111-4111-8111-111111111111';

function poolReturning(planId) {
  const calls = [];
  return {
    calls,
    async query(sql, values) {
      calls.push({ sql, values });
      if (!/FROM baye_subscriptions s/.test(sql)) throw new Error('Unexpected SQL');
      return { rows: planId ? [{ plan_id: planId }] : [] };
    },
  };
}

test('effective paid plan requires active period and a verified successful payment', async () => {
  const pool = poolReturning('pro');
  const store = createAccountQuotaStore({ pool });
  assert.equal(await store.effectivePlan(ACCOUNT_ID), 'pro');
  const query = pool.calls[0].sql;
  assert.match(query, /s.status = 'active'/);
  assert.match(query, /s.current_period_start <= NOW\(\)/);
  assert.match(query, /s.current_period_end > NOW\(\)/);
  assert.match(query, /t.status = 'succeeded'/);
  assert.match(query, /t.verified_at IS NOT NULL/);
  assert.deepEqual(pool.calls[0].values, [ACCOUNT_ID]);
});

test('effective plan fails closed to FREE when no verified active subscription exists', async () => {
  const pool = poolReturning(null);
  const store = createAccountQuotaStore({ pool });
  assert.equal(await store.effectivePlan(ACCOUNT_ID), 'free');
});

test('effective plan rejects malformed account identifiers without querying storage', async () => {
  const pool = poolReturning(null);
  const store = createAccountQuotaStore({ pool });
  assert.equal(await store.effectivePlan('not-an-account-id'), 'free');
  assert.equal(pool.calls.length, 0);
});
