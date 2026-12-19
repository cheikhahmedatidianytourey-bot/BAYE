import test from 'node:test';
import assert from 'node:assert/strict';
import { checkQuota, getPlan, publicPlanCatalog } from '../server/subscription-policy.js';

test('FREE, PLUS, PRO and ULTRA expose the approved monthly quotas', () => {
  const expected = {
    free: { text: 30, image: 3, video: 0, agent: 3 },
    plus: { text: 150, image: 10, video: 0, agent: 15 },
    pro: { text: 1000, image: 100, video: 20, agent: 100 },
    ultra: { text: 5000, image: 500, video: 100, agent: 500 },
  };
  for (const [planId, quotas] of Object.entries(expected)) {
    assert.deepEqual(getPlan(planId).quotas, quotas);
  }
});

test('every plan exposes the same core modules; ULTRA adds priority', () => {
  const modules = ['studio', 'academy', 'motion', 'builder', 'agent', 'conversation'];
  for (const planId of ['free', 'plus', 'pro', 'ultra']) {
    for (const moduleId of modules) assert.ok(getPlan(planId).features.includes(moduleId));
  }
  assert.ok(getPlan('ultra').features.includes('priority'));
  assert.ok(!getPlan('free').features.includes('priority'));
});

test('quota boundaries are enforced independently for each plan', () => {
  assert.equal(checkQuota('free', 'text', 29).allowed, true);
  assert.equal(checkQuota('free', 'text', 30).allowed, false);
  assert.equal(checkQuota('plus', 'text', 149).allowed, true);
  assert.equal(checkQuota('plus', 'text', 150).allowed, false);
  assert.equal(checkQuota('pro', 'image', 99).allowed, true);
  assert.equal(checkQuota('pro', 'image', 100).allowed, false);
  assert.equal(checkQuota('ultra', 'agent', 499).allowed, true);
  assert.equal(checkQuota('ultra', 'agent', 500).allowed, false);
});

test('zero quota is denied and reports feature_not_included', () => {
  assert.equal(checkQuota('free', 'video', 0).reason, 'feature_not_included');
  assert.equal(checkQuota('plus', 'video', 0).reason, 'feature_not_included');
});

test('unknown plans and invalid usage fail closed', () => {
  assert.equal(getPlan('unknown'), null);
  assert.equal(checkQuota('unknown', 'text', 0).allowed, false);
  assert.equal(checkQuota('free', 'text', -1).allowed, false);
});

test('quota check is non-mutating and reports remaining usage', () => {
  assert.deepEqual(checkQuota('free', 'text', 10), {
    allowed: true,
    plan: 'free',
    usageType: 'text',
    limit: 30,
    used: 10,
    remaining: 20,
    reason: 'within_quota',
  });
});

test('public catalog lists four plans and does not invent paid prices', () => {
  const catalog = publicPlanCatalog();
  assert.deepEqual(catalog.map((plan) => plan.id), ['free', 'plus', 'pro', 'ultra']);
  assert.equal(catalog[0].priceStatus, 'fixed');
  assert.equal(catalog[0].monthlyPriceMinor, 0);
  for (const plan of catalog.slice(1)) {
    assert.equal(plan.priceStatus, 'not_set');
    assert.equal(plan.monthlyPriceMinor, null);
  }
});
