// Subscription policy foundation: plan quotas are public policy, not payment proof.
const CORE_MODULES = Object.freeze([
  'studio',
  'academy',
  'motion',
  'builder',
  'agent',
  'conversation',
]);

const sharedFeatures = Object.freeze([...CORE_MODULES]);

export const SUBSCRIPTION_PLANS = Object.freeze({
  free: Object.freeze({
    id: 'free',
    name: 'BAYE FREE',
    monthlyPriceMinor: 0,
    currency: 'XOF',
    quotas: Object.freeze({ text: 30, image: 3, video: 0, agent: 3 }),
    features: sharedFeatures,
  }),
  plus: Object.freeze({
    id: 'plus',
    name: 'BAYE PLUS',
    monthlyPriceMinor: null,
    currency: 'XOF',
    quotas: Object.freeze({ text: 150, image: 10, video: 0, agent: 15 }),
    features: sharedFeatures,
  }),
  pro: Object.freeze({
    id: 'pro',
    name: 'BAYE PRO',
    monthlyPriceMinor: null,
    currency: 'XOF',
    quotas: Object.freeze({ text: 1000, image: 100, video: 20, agent: 100 }),
    features: sharedFeatures,
  }),
  ultra: Object.freeze({
    id: 'ultra',
    name: 'BAYE ULTRA',
    monthlyPriceMinor: null,
    currency: 'XOF',
    quotas: Object.freeze({ text: 5000, image: 500, video: 100, agent: 500 }),
    features: Object.freeze([...CORE_MODULES, 'priority']),
  }),
});

const validPlans = new Set(Object.keys(SUBSCRIPTION_PLANS));
const validUsageTypes = new Set(['text', 'image', 'video', 'agent']);

export function getPlan(planId = 'free') {
  return validPlans.has(planId) ? SUBSCRIPTION_PLANS[planId] : null;
}

export function checkQuota(planId, usageType, used = 0) {
  const plan = getPlan(planId);
  if (!plan || !validUsageTypes.has(usageType) || !Number.isSafeInteger(used) || used < 0) {
    return { allowed: false, reason: 'invalid_input' };
  }
  const limit = plan.quotas[usageType];
  return {
    allowed: limit > 0 && used < limit,
    plan: plan.id,
    usageType,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    reason: limit === 0 ? 'feature_not_included' : used >= limit ? 'quota_exceeded' : 'within_quota',
  };
}

export function publicPlanCatalog() {
  return Object.values(SUBSCRIPTION_PLANS).map((plan) => ({
    id: plan.id,
    name: plan.name,
    currency: plan.currency,
    monthlyPriceMinor: plan.monthlyPriceMinor,
    priceStatus: plan.id === 'free' ? 'fixed' : 'not_set',
    quotas: { ...plan.quotas },
    features: [...plan.features],
  }));
}

// Temporary process-local usage counters; not durable account billing.
const usage = new Map();
const period = () => new Date().toISOString().slice(0, 7);
const usageKey = (identity, type) => period() + '|' + identity + '|' + type;

export function consumeFreeQuota(identity, type) {
  if (typeof identity !== 'string' || !identity || !validUsageTypes.has(type)) {
    return { allowed: false, reason: 'invalid_input' };
  }
  const key = usageKey(identity, type);
  const used = usage.get(key) || 0;
  const result = checkQuota('free', type, used);
  if (result.allowed) {
    usage.set(key, used + 1);
    return { ...result, used: used + 1, remaining: result.remaining - 1 };
  }
  return result;
}

export function refundFreeQuota(identity, type) {
  if (typeof identity !== 'string' || !identity || !validUsageTypes.has(type)) return false;
  const key = usageKey(identity, type);
  const used = usage.get(key) || 0;
  if (used <= 0) return false;
  if (used === 1) usage.delete(key);
  else usage.set(key, used - 1);
  return true;
}

export function quotaUsage(identity) {
  const result = { period: period(), plan: 'free', usage: {} };
  for (const type of validUsageTypes) {
    const used = usage.get(usageKey(identity, type)) || 0;
    const limit = SUBSCRIPTION_PLANS.free.quotas[type];
    result.usage[type] = { used, limit, remaining: Math.max(0, limit - used) };
  }
  return result;
}
