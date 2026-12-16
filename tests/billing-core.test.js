import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BillingConfigurationError, resolveBillingContext, validatePrice,
  findPlanPrice, formatBillingAmount,
} from '../server/billing-core.js';

test('country defaults select local billing currencies', () => {
  assert.deepEqual(resolveBillingContext({ billingCountry: 'us' }), { country: 'US', currency: 'USD', source: 'country_default' });
  assert.deepEqual(resolveBillingContext({ billingCountry: 'FR' }), { country: 'FR', currency: 'EUR', source: 'country_default' });
  assert.deepEqual(resolveBillingContext({ billingCountry: 'SN' }), { country: 'SN', currency: 'XOF', source: 'country_default' });
  assert.deepEqual(resolveBillingContext({ billingCountry: 'CI' }), { country: 'CI', currency: 'XOF', source: 'country_default' });
});

test('user may select another supported currency explicitly', () => {
  assert.deepEqual(resolveBillingContext({ billingCountry: 'SN', preferredCurrency: 'EUR' }), { country: 'SN', currency: 'EUR', source: 'user_selection' });
});

test('invalid or unconfigured country and unsupported currency fail closed', () => {
  assert.throws(() => resolveBillingContext({ billingCountry: 'SEN' }), { code: 'INVALID_BILLING_COUNTRY' });
  assert.throws(() => resolveBillingContext({ billingCountry: 'ZZ' }), { code: 'COUNTRY_CURRENCY_UNCONFIGURED' });
  assert.throws(() => resolveBillingContext({ billingCountry: 'US', preferredCurrency: 'BTC' }), { code: 'UNSUPPORTED_CURRENCY' });
});

test('price validation uses integer minor units and enforces plan rules', () => {
  assert.deepEqual(validatePrice({ planId: 'plus', country: 'SN', currency: 'XOF', amountMinor: 1000 }), {
    planId: 'plus', country: 'SN', currency: 'XOF', amountMinor: 1000, interval: 'month',
  });
  assert.throws(() => validatePrice({ planId: 'plus', country: 'US', currency: 'USD', amountMinor: 0 }), { code: 'ZERO_PAID_PLAN_PRICE' });
  assert.throws(() => validatePrice({ planId: 'free', country: 'SN', currency: 'XOF', amountMinor: 100 }), { code: 'FREE_PLAN_PRICE' });
  assert.throws(() => validatePrice({ planId: 'pro', country: 'US', currency: 'USD', amountMinor: 12.5 }), { code: 'INVALID_PRICE' });
});

test('price lookup chooses the latest effective active price only', () => {
  const prices = [
    { planId: 'plus', country: 'US', currency: 'USD', amountMinor: 500, active: true, effectiveAt: '2026-01-01T00:00:00Z' },
    { planId: 'plus', country: 'US', currency: 'USD', amountMinor: 700, active: true, effectiveAt: '2026-12-01T00:00:00Z' },
    { planId: 'plus', country: 'US', currency: 'USD', amountMinor: 900, active: true, effectiveAt: '2027-01-01T00:00:00Z' },
  ];
  assert.equal(findPlanPrice(prices, { planId: 'plus', country: 'US', currency: 'USD', at: '2026-12-07T00:00:00Z' }).amountMinor, 700);
});

test('formatting respects zero-decimal XOF and two-decimal USD', () => {
  assert.match(formatBillingAmount(1000, 'XOF', 'fr-FR'), /1/);
  assert.match(formatBillingAmount(1299, 'USD', 'en-US'), /12\.99/);
});
