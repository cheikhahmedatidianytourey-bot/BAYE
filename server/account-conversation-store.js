import crypto from 'node:crypto';

const MAX_MESSAGES = 500;
const MAX_CONTENT_CHARS = 50000;
const MAX_TOTAL_CHARS = 58000;
const DEFAULT_PAGE_SIZE = 16;
const MAX_PAGE_SIZE = 50;
const MAX_CONVERSATIONS_PER_ACCOUNT = 50;
const MODULE = /^[a-z][a-z0-9_-]{0,31}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function keyFromEnvironment(value) {
  if (typeof value !== 'string') throw new TypeError('Conversation encryption keys must be base64-encoded 32-byte values.');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) throw new TypeError('Conversation encryption keys must be base64-encoded 32-byte values.');
  return key;
}

function buildKeyring({ encryptionKey, encryptionKeys, activeKeyVersion = 1 } = {}) {
  const source = encryptionKeys && typeof encryptionKeys === 'object' && !Array.isArray(encryptionKeys) ? encryptionKeys : (encryptionKey ? { 1: encryptionKey } : {});
  const keys = new Map();
  for (const [rawVersion, encodedKey] of Object.entries(source)) {
    const version = Number(rawVersion);
    if (!Number.isSafeInteger(version) || version < 1 || version > 32767) throw new TypeError('Conversation key versions must be integers between 1 and 32767.');
    keys.set(version, keyFromEnvironment(encodedKey));
  }
  const activeVersion = Number(activeKeyVersion);
  if (!keys.size || !Number.isSafeInteger(activeVersion) || !keys.has(activeVersion)) throw new TypeError('The active conversation encryption key version is missing from the keyring.');
  return { keys, activeVersion };
}

function assertId(value, label) {
  if (typeof value !== 'string' || !UUID.test(value)) throw Object.assign(new TypeError(label + ' invalide.'), { status: 400 });
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 16) {
    throw Object.assign(new TypeError('Entre 1 et 16 messages sont requis.'), { status: 400 });
  }
  let totalChars = 0;
  return messages.map((message) => {
    if (!message || typeof message !== 'object' || Array.isArray(message)
        || !['user', 'assistant'].includes(message.role)
        || typeof message.content !== 'string'
        || !message.content.trim()
        || message.content.length > MAX_CONTENT_CHARS) {
      throw Object.assign(new TypeError('Message invalide : seuls les messages texte utilisateur ou BAYE sont conservés.'), { status: 400 });
    }
    const content = message.content.trim();
    totalChars += content.length;
    if (totalChars > MAX_TOTAL_CHARS) {
      throw Object.assign(new TypeError('Historique trop volumineux.'), { status: 400 });
    }
    return { role: message.role, content };
  });
}

function aad(accountId, conversationId, sequence, keyVersion) {
  return Buffer.from(accountId + ':' + conversationId + ':' + sequence + ':' + keyVersion, 'utf8');
}

function encryptContent(key, accountId, conversationId, sequence, keyVersion, content) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(accountId, conversationId, sequence, keyVersion));
  const ciphertext = Buffer.concat([cipher.update(content, 'utf8'), cipher.final()]);
  return { ciphertext, nonce, authTag: cipher.getAuthTag(), keyVersion };
}

function decryptContent(keys, accountId, conversationId, sequence, row) {
  const keyVersion = Number(row.key_version);
  const key = keys.get(keyVersion);
  if (!key) throw new Error('Conversation encryption key version is unavailable.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(row.nonce));
  decipher.setAAD(aad(accountId, conversationId, sequence, keyVersion));
  decipher.setAuthTag(Buffer.from(row.auth_tag));
  return Buffer.concat([decipher.update(Buffer.from(row.ciphertext)), decipher.final()]).toString('utf8');
}

export function createAccountConversationStore({ pool, encryptionKey, encryptionKeys, activeKeyVersion = 1 } = {}) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') {
    throw new TypeError('PostgreSQL pool with query/connect required.');
  }
  const keyring = buildKeyring({ encryptionKey, encryptionKeys, activeKeyVersion });

  async function create(accountId, input = {}) {
    if (typeof input.module !== 'string' || !MODULE.test(input.module)) {
      throw Object.assign(new TypeError('Module de conversation invalide.'), { status: 400 });
    }
    const id = crypto.randomUUID();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Serialize creation per account by locking its authoritative account row.
      const account = await client.query('SELECT id FROM baye_accounts WHERE id = $1 FOR UPDATE', [accountId]);
      if (!account.rows[0]) throw Object.assign(new Error('Compte introuvable.'), { status: 404 });
      const count = await client.query(
        'SELECT COUNT(*)::integer AS total FROM baye_conversations WHERE account_id = $1',
        [accountId],
      );
      if (Number(count.rows[0]?.total || 0) >= MAX_CONVERSATIONS_PER_ACCOUNT) {
        throw Object.assign(new Error('Limite de 50 conversations enregistrées par compte atteinte.'), { status: 429 });
      }
      const result = await client.query(
        `INSERT INTO baye_conversations (id, account_id, module)
         VALUES ($1, $2, $3)
         RETURNING id, module, title, message_count, created_at, updated_at`,
        [id, accountId, input.module],
      );
      await client.query('COMMIT');
      return result.rows[0];
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function list(accountId, limit = 30) {
    const boundedLimit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(50, limit)) : 30;
    const result = await pool.query(
      `SELECT id, module, title, message_count, created_at, updated_at
       FROM baye_conversations WHERE account_id = $1
       ORDER BY updated_at DESC, id DESC LIMIT $2`,
      [accountId, boundedLimit],
    );
    return result.rows;
  }

  async function get(accountId, conversationId, { limit = DEFAULT_PAGE_SIZE, before = null } = {}) {
    assertId(conversationId, 'Identifiant de conversation');
    const boundedLimit = Number.isSafeInteger(limit) ? Math.max(1, Math.min(MAX_PAGE_SIZE, limit)) : DEFAULT_PAGE_SIZE;
    const boundedBefore = before === null ? null : (Number.isSafeInteger(before) && before > 0 ? before : NaN);
    if (Number.isNaN(boundedBefore)) throw Object.assign(new TypeError('Curseur de pagination invalide.'), { status: 400 });
    const found = await pool.query(
      `SELECT id, module, title, message_count, created_at, updated_at
       FROM baye_conversations WHERE id = $1 AND account_id = $2 LIMIT 1`,
      [conversationId, accountId],
    );
    if (!found.rows[0]) return null;
    const rows = await pool.query(
      `SELECT sequence, role, key_version, ciphertext, nonce, auth_tag, created_at
       FROM baye_conversation_messages
       WHERE conversation_id = $1 AND account_id = $2
         AND ($3::integer IS NULL OR sequence < $3)
       ORDER BY sequence DESC LIMIT $4`,
      [conversationId, accountId, boundedBefore, boundedLimit + 1],
    );
    const hasMore = rows.rows.length > boundedLimit;
    const pageRows = rows.rows.slice(0, boundedLimit).reverse();
    const messages = pageRows.map((row) => ({
      role: row.role,
      content: decryptContent(keyring.keys, accountId, conversationId, Number(row.sequence), row),
      createdAt: row.created_at,
      sequence: Number(row.sequence),
    }));
    return {
      ...found.rows[0],
      messages,
      hasMore,
      nextBefore: hasMore && pageRows.length ? Number(pageRows[0].sequence) : null,
    };
  }

  async function append(accountId, conversationId, input) {
    assertId(conversationId, 'Identifiant de conversation');
    const messages = normalizeMessages(input);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const found = await client.query(
        'SELECT message_count FROM baye_conversations WHERE id = $1 AND account_id = $2 FOR UPDATE',
        [conversationId, accountId],
      );
      if (!found.rows[0]) {
        await client.query('ROLLBACK');
        return null;
      }
      const current = Number(found.rows[0].message_count);
      if (!Number.isSafeInteger(current) || current < 0 || current + messages.length > MAX_MESSAGES) {
        throw Object.assign(new Error('Limite de 500 messages par conversation atteinte.'), { status: 413 });
      }
      for (let index = 0; index < messages.length; index++) {
        const sequence = current + index + 1;
        const encrypted = encryptContent(keyring.keys.get(keyring.activeVersion), accountId, conversationId, sequence, keyring.activeVersion, messages[index].content);
        await client.query(
          `INSERT INTO baye_conversation_messages
           (account_id, conversation_id, sequence, role, key_version, ciphertext, nonce, auth_tag)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [accountId, conversationId, sequence, messages[index].role, encrypted.keyVersion, encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
        );
      }
      const updated = await client.query(
        `UPDATE baye_conversations
         SET message_count = $3, updated_at = NOW()
         WHERE id = $1 AND account_id = $2
         RETURNING id, module, title, message_count, created_at, updated_at`,
        [conversationId, accountId, current + messages.length],
      );
      await client.query('COMMIT');
      return updated.rows[0] || null;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function remove(accountId, conversationId) {
    assertId(conversationId, 'Identifiant de conversation');
    const result = await pool.query(
      'DELETE FROM baye_conversations WHERE id = $1 AND account_id = $2 RETURNING id',
      [conversationId, accountId],
    );
    return result.rows.length > 0;
  }

  return Object.freeze({ create, list, get, append, remove });
}
