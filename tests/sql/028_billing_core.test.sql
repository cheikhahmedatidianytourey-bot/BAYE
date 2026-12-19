-- Integration checks for 028_billing_core.sql.
BEGIN;

DO $$
DECLARE
  account_id UUID;
  account_id2 UUID;
  rejected BOOLEAN;
  plan_count INTEGER;
BEGIN
  INSERT INTO baye_accounts(token_hash, plan_id)
  VALUES (repeat('c', 64), 'plus')
  RETURNING id INTO account_id;

  SELECT COUNT(*) INTO plan_count FROM baye_billing_plans;
  IF plan_count <> 4 THEN
    RAISE EXCEPTION 'expected four billing plans, got %', plan_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM baye_plan_prices
    WHERE plan_id = 'plus' AND billing_country = 'SN'
      AND currency = 'XOF' AND amount_minor = 1000 AND active = TRUE
  ) THEN
    RAISE EXCEPTION 'provisional Senegal PLUS price is missing';
  END IF;

  INSERT INTO baye_billing_profiles(account_id, billing_country, preferred_currency)
  VALUES (account_id, 'SN', 'XOF');

  INSERT INTO baye_accounts(token_hash, plan_id)
  VALUES (repeat('d', 64), 'free')
  RETURNING id INTO account_id2;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_billing_profiles(account_id, billing_country, preferred_currency)
    VALUES (account_id2, 'sn', 'xof');
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'lowercase billing country/currency was accepted';
  END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_plan_prices(plan_id, billing_country, currency, amount_minor)
    VALUES ('free', 'SN', 'XOF', 1);
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'non-zero FREE price was accepted';
  END IF;

  INSERT INTO baye_payment_transactions(
    account_id, provider, idempotency_key, amount_minor, currency, status
  ) VALUES (account_id, 'wave', 'billing-test-idempotency', 1000, 'XOF', 'pending');

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_payment_transactions(
      account_id, provider, idempotency_key, amount_minor, currency, status
    ) VALUES (account_id, 'wave', 'billing-test-idempotency', 1000, 'XOF', 'pending');
  EXCEPTION WHEN unique_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'duplicate billing idempotency key was accepted';
  END IF;
END $$;

ROLLBACK;
