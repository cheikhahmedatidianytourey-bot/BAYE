-- Isolated PostgreSQL contract tests for encrypted account conversations.
BEGIN;
INSERT INTO baye_accounts (id, token_hash)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'conversation-test-account-a'),
  ('22222222-2222-4222-8222-222222222222', 'conversation-test-account-b');
INSERT INTO baye_conversations (id, account_id, module)
VALUES
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'global');
INSERT INTO baye_conversation_messages
  (account_id, conversation_id, sequence, role, ciphertext, nonce, auth_tag)
VALUES
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
   1, 'user', decode('01', 'hex'), decode(repeat('ab', 12), 'hex'), decode(repeat('cd', 16), 'hex'));

DO $$
DECLARE rejected BOOLEAN := FALSE;
BEGIN
  BEGIN
    INSERT INTO baye_conversation_messages
      (account_id, conversation_id, sequence, role, ciphertext, nonce, auth_tag)
    VALUES
      ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       2, 'user', decode('02', 'hex'), decode(repeat('ab', 12), 'hex'), decode(repeat('cd', 16), 'hex'));
  EXCEPTION WHEN foreign_key_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'cross-account message insert was not rejected'; END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_conversation_messages
      (account_id, conversation_id, sequence, role, ciphertext, nonce, auth_tag)
    VALUES
      ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       2, 'system', decode('02', 'hex'), decode(repeat('ab', 12), 'hex'), decode(repeat('cd', 16), 'hex'));
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'unsupported message role was not rejected'; END IF;

  rejected := FALSE;
  BEGIN
    INSERT INTO baye_conversation_messages
      (account_id, conversation_id, sequence, role, ciphertext, nonce, auth_tag)
    VALUES
      ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
       3, 'assistant', decode('03', 'hex'), decode(repeat('ab', 11), 'hex'), decode(repeat('cd', 16), 'hex'));
  EXCEPTION WHEN check_violation THEN
    rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'invalid AES-GCM nonce length was not rejected'; END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'baye_conversation_messages'
      AND column_name IN ('content', 'body', 'message_text')
  ) THEN
    RAISE EXCEPTION 'plaintext conversation content column exists';
  END IF;
END $$;

ROLLBACK;

DO $$ DECLARE rejected BOOLEAN := FALSE; BEGIN
  BEGIN
    INSERT INTO baye_conversation_messages
      (account_id, conversation_id, sequence, role, key_version, ciphertext, nonce, auth_tag)
    VALUES
      ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 2, 'assistant', 0, decode('04', 'hex'), decode(repeat('ef', 12), 'hex'), decode(repeat('ab', 16), 'hex'));
  EXCEPTION WHEN check_violation THEN rejected := TRUE;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'invalid conversation key version was not rejected'; END IF;
END $$;
