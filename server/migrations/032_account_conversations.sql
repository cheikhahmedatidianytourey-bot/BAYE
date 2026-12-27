-- BAYE: account-isolated, application-encrypted conversation storage.
-- Apply only through a reviewed migration process; never run automatically at startup.
BEGIN;
CREATE TABLE IF NOT EXISTS baye_conversations (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES baye_accounts(id) ON DELETE CASCADE,
  module TEXT NOT NULL CHECK (module ~ '^[a-z][a-z0-9_-]{0,31}$'),
  title TEXT NOT NULL DEFAULT 'Nouvelle conversation' CHECK (length(title) BETWEEN 1 AND 120),
  message_count INTEGER NOT NULL DEFAULT 0 CHECK (message_count BETWEEN 0 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, id)
);
CREATE INDEX IF NOT EXISTS baye_conversations_account_updated_idx
  ON baye_conversations(account_id, updated_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS baye_conversation_messages (
  id BIGSERIAL PRIMARY KEY,
  account_id UUID NOT NULL,
  conversation_id UUID NOT NULL,
  sequence INTEGER NOT NULL CHECK (sequence BETWEEN 1 AND 500),
  role TEXT NOT NULL CHECK (role IN ('user','assistant')),
  key_version SMALLINT NOT NULL DEFAULT 1 CHECK (key_version BETWEEN 1 AND 32767),
  ciphertext BYTEA NOT NULL CHECK (octet_length(ciphertext) BETWEEN 1 AND 200000),
  nonce BYTEA NOT NULL CHECK (octet_length(nonce) = 12),
  auth_tag BYTEA NOT NULL CHECK (octet_length(auth_tag) = 16),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT baye_conversation_message_owner_fk
    FOREIGN KEY (account_id, conversation_id)
    REFERENCES baye_conversations(account_id, id) ON DELETE CASCADE,
  UNIQUE (conversation_id, sequence)
);
CREATE INDEX IF NOT EXISTS baye_conversation_messages_owner_idx
  ON baye_conversation_messages(account_id, conversation_id, sequence);
COMMIT;
