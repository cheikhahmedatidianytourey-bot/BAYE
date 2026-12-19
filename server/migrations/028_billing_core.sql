-- BAYE G28: country-aware billing foundation. Apply through reviewed migrations only.
BEGIN;

ALTER TABLE baye_accounts DROP CONSTRAINT IF EXISTS baye_accounts_plan_id_check;
ALTER TABLE baye_accounts
  ADD CONSTRAINT baye_accounts_plan_id_check
  CHECK (plan_id IN ('free', 'plus', 'pro', 'ultra'));

CREATE TABLE IF NOT EXISTS baye_billing_profiles (
  account_id UUID PRIMARY KEY REFERENCES baye_accounts(id) ON DELETE CASCADE,
  billing_country CHAR(2) NOT NULL,
  preferred_currency CHAR(3),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (billing_country = UPPER(billing_country)),
  CHECK (preferred_currency IS NULL OR preferred_currency = UPPER(preferred_currency))
);

CREATE TABLE IF NOT EXISTS baye_billing_plans (
  plan_id TEXT PRIMARY KEY CHECK (plan_id IN ('free', 'plus', 'pro', 'ultra')),
  display_name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order SMALLINT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO baye_billing_plans(plan_id, display_name, sort_order) VALUES
  ('free', 'Free', 0), ('plus', 'Plus', 1), ('pro', 'Pro', 2), ('ultra', 'Ultra', 3)
ON CONFLICT (plan_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS baye_plan_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id TEXT NOT NULL REFERENCES baye_billing_plans(plan_id),
  billing_country CHAR(2) NOT NULL,
  currency CHAR(3) NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  billing_interval TEXT NOT NULL DEFAULT 'month' CHECK (billing_interval IN ('month', 'year')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  effective_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (billing_country = UPPER(billing_country)),
  CHECK (currency = UPPER(currency)),
  CHECK ((plan_id = 'free' AND amount_minor = 0) OR (plan_id <> 'free' AND amount_minor > 0))
);
CREATE INDEX IF NOT EXISTS baye_plan_prices_lookup_idx
  ON baye_plan_prices(plan_id, billing_country, currency, active, effective_at DESC);

-- Provisional Senegal prices only. Other currencies remain unpriced until explicitly configured.
INSERT INTO baye_plan_prices(plan_id, billing_country, currency, amount_minor)
SELECT p.plan_id, 'SN', 'XOF', p.amount_minor
FROM (VALUES ('free', 0::BIGINT), ('plus', 1000::BIGINT), ('pro', 2500::BIGINT), ('ultra', 5000::BIGINT))
  AS p(plan_id, amount_minor)
WHERE NOT EXISTS (
  SELECT 1 FROM baye_plan_prices existing
  WHERE existing.plan_id = p.plan_id AND existing.billing_country = 'SN'
    AND existing.currency = 'XOF' AND existing.active = TRUE
);

CREATE TABLE IF NOT EXISTS baye_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES baye_accounts(id) ON DELETE RESTRICT,
  plan_id TEXT NOT NULL REFERENCES baye_billing_plans(plan_id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'past_due', 'cancelled', 'expired')),
  billing_country CHAR(2) NOT NULL,
  currency CHAR(3) NOT NULL,
  price_amount_minor BIGINT NOT NULL CHECK (price_amount_minor >= 0),
  billing_interval TEXT NOT NULL CHECK (billing_interval IN ('month', 'year')),
  started_at TIMESTAMPTZ,
  current_period_start TIMESTAMPTZ,
  current_period_end TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS baye_subscriptions_account_idx
  ON baye_subscriptions(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS baye_payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES baye_accounts(id) ON DELETE RESTRICT,
  subscription_id UUID REFERENCES baye_subscriptions(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL,
  provider_transaction_id TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(provider, provider_transaction_id)
);
CREATE INDEX IF NOT EXISTS baye_payment_account_idx
  ON baye_payment_transactions(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS baye_billing_admin_audit (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before_data JSONB,
  after_data JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS baye_billing_admin_audit_created_idx
  ON baye_billing_admin_audit(created_at DESC);

COMMIT;
