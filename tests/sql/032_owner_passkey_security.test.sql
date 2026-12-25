BEGIN;

INSERT INTO baye_owner_security (owner_id, passphrase_salt, passphrase_hash)
VALUES ('owner-security-test', decode(repeat('11', 16), 'hex'), decode(repeat('22', 64), 'hex'));

INSERT INTO baye_owner_passkeys
  (id, owner_id, credential_id, public_key, counter, transports, device_type, backed_up, label)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'owner-security-test', 'test-credential-id',
   decode('aabbcc', 'hex'), 0, ARRAY['internal']::text[], 'singleDevice', false, 'Test device');

INSERT INTO baye_owner_preauth (token_hash, owner_id, expires_at)
VALUES (repeat('33', 64), 'owner-security-test', NOW() + INTERVAL '5 minutes');

INSERT INTO baye_owner_challenges
  (id, owner_id, challenge, purpose, context_hash, expires_at)
VALUES
  ('00000000-0000-4000-8000-000000000002', 'owner-security-test', 'test-challenge',
   'authentication', repeat('33', 64), NOW() + INTERVAL '5 minutes');

INSERT INTO baye_owner_sessions (token_hash, owner_id, passkey_id, expires_at)
VALUES (
  repeat('44', 64), 'owner-security-test', '00000000-0000-4000-8000-000000000001',
  NOW() + INTERVAL '15 minutes'
);

DO $$
DECLARE
  changed_count INTEGER;
  authorized_count INTEGER;
BEGIN
  UPDATE baye_owner_challenges
     SET consumed_at = NOW()
   WHERE id = '00000000-0000-4000-8000-000000000002'
     AND consumed_at IS NULL AND expires_at > NOW();
  GET DIAGNOSTICS changed_count = ROW_COUNT;
  IF changed_count <> 1 THEN
    RAISE EXCEPTION 'First challenge consumption must succeed exactly once';
  END IF;

  UPDATE baye_owner_challenges
     SET consumed_at = NOW()
   WHERE id = '00000000-0000-4000-8000-000000000002'
     AND consumed_at IS NULL AND expires_at > NOW();
  GET DIAGNOSTICS changed_count = ROW_COUNT;
  IF changed_count <> 0 THEN
    RAISE EXCEPTION 'Challenge replay must not be consumable';
  END IF;

  SELECT COUNT(*) INTO authorized_count
    FROM baye_owner_sessions s
    JOIN baye_owner_passkeys p ON p.id = s.passkey_id
   WHERE s.token_hash = repeat('44', 64)
     AND s.revoked_at IS NULL AND s.expires_at > NOW()
     AND p.status = 'active';
  IF authorized_count <> 1 THEN
    RAISE EXCEPTION 'A session linked to an active passkey must resolve';
  END IF;

  UPDATE baye_owner_passkeys
     SET status = 'revoked', revoked_at = NOW()
   WHERE id = '00000000-0000-4000-8000-000000000001';

  SELECT COUNT(*) INTO authorized_count
    FROM baye_owner_sessions s
    JOIN baye_owner_passkeys p ON p.id = s.passkey_id
   WHERE s.token_hash = repeat('44', 64)
     AND s.revoked_at IS NULL AND s.expires_at > NOW()
     AND p.status = 'active';
  IF authorized_count <> 0 THEN
    RAISE EXCEPTION 'A session linked to a revoked passkey must no longer resolve';
  END IF;
END $$;

DO $$
BEGIN
  BEGIN
    INSERT INTO baye_owner_passkeys
      (id, owner_id, credential_id, public_key, counter, device_type, label)
    VALUES
      ('00000000-0000-4000-8000-000000000003', 'owner-security-test', 'invalid-device-type',
       decode('aabbcc', 'hex'), 0, 'unsupported', 'Invalid device');
    RAISE EXCEPTION 'Invalid passkey device type was accepted';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = current_schema()
       AND table_name IN ('baye_owner_security', 'baye_owner_passkeys', 'baye_owner_challenges', 'baye_owner_sessions')
       AND column_name ILIKE ANY (ARRAY['%fingerprint%', '%biometric%', '%template%'])
  ) THEN
    RAISE EXCEPTION 'Raw biometric data must never be stored by BAYE';
  END IF;
END $$;

ROLLBACK;
