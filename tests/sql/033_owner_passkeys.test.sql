-- Integration checks for 033_owner_passkeys.sql.
-- Run against a disposable PostgreSQL database after applying migration 033.
BEGIN;

INSERT INTO baye_owner_passkeys (
  owner_id, credential_id, public_key, counter, transports, device_type, backed_up
) VALUES (
  'owner-passkey-test', 'credential-owner-test-1', decode('aabbcc', 'hex'),
  0, ARRAY['internal'], 'singleDevice', FALSE
);

DO $$
DECLARE
  rejected BOOLEAN;
BEGIN
  rejected := FALSE;
  BEGIN
    INSERT INTO baye_owner_passkeys (
      owner_id, credential_id, public_key, counter, transports, device_type, backed_up
    ) VALUES (
      'owner-passkey-test', 'credential-owner-test-2', decode('ddeeff', 'hex'),
      0, ARRAY['internal'], 'singleDevice', FALSE
    );
  EXCEPTION WHEN unique_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'second active owner passkey was accepted';
  END IF;
END;
$$;

UPDATE baye_owner_passkeys
   SET status = 'revoked', revoked_at = NOW()
 WHERE owner_id = 'owner-passkey-test'
   AND credential_id = 'credential-owner-test-1';

INSERT INTO baye_owner_passkeys (
  owner_id, credential_id, public_key, counter, transports, device_type, backed_up
) VALUES (
  'owner-passkey-test', 'credential-owner-test-2', decode('ddeeff', 'hex'),
  0, ARRAY['internal'], 'singleDevice', FALSE
);

INSERT INTO baye_owner_webauthn_challenges (
  owner_id, purpose, challenge, expires_at
) VALUES (
  'owner-passkey-test', 'authentication', 'challenge-owner-test', NOW() + INTERVAL '5 minutes'
);

UPDATE baye_owner_webauthn_challenges
   SET consumed_at = NOW()
 WHERE owner_id = 'owner-passkey-test'
   AND challenge = 'challenge-owner-test'
   AND consumed_at IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM baye_owner_webauthn_challenges
     WHERE owner_id = 'owner-passkey-test'
       AND challenge = 'challenge-owner-test'
       AND consumed_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'challenge consumption was not persisted';
  END IF;
END;
$$;

INSERT INTO baye_owner_sessions (owner_id, token_hash, expires_at)
VALUES ('owner-passkey-test', repeat('a', 64), NOW() + INTERVAL '10 minutes');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM baye_owner_sessions
     WHERE owner_id = 'owner-passkey-test'
       AND token_hash = repeat('a', 64)
       AND revoked_at IS NULL
       AND expires_at > NOW()
  ) THEN
    RAISE EXCEPTION 'active owner session was not persisted';
  END IF;
END;
$$;

ROLLBACK;
