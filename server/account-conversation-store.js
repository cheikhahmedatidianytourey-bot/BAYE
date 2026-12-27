import crypto from 'node:crypto';

const MAX_MESSAGES = 500;
const MAX_CONTENT_CHARS = 6000;
const MAX_TOTAL_CHARS = 14000;
const MAX_TITLE_CHARS = 120;
const MODULE = /^[a-z][a-z0-9_-]{0,31}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function keyFromEnvironment(value) {
  if (typeof value !== 'string') throw new TypeError('BAYE_CONVERSATION_ENCRYPTION_KEY must be configured.');
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32 || key.toString('base64').replace(/=+$/, '') !== value.replace(/=+$/, '')) {
    throw new TypeError('BAYE_CONVERSATION_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  }
  return key;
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

function aad(accountId, conversationId, sequence) {
  return Buffer.from(accountId + ':' + conversationId + ':' + sequence, 'utf8');
}

function encryptContent(key, accountId, conversationId, sequence, content) {
  const nonce = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(accountId, conversationId, sequence));
  const ciphertext = Buffer.concat([cipher.update(content, 'utf8'), cipher.final()]);
  return { ciphertext, nonce, authTag: cipher.getAuthTag() };
}

function decryptContent(key, accountId, conversationId, sequence, row) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(row.nonce));
  decipher.setAAD(aad(accountId, conversationId, sequence));
  decipher.setAuthTag(Buffer.from(row.auth_tag));
  return Buffer.concat([decipher.update(Buffer.from(row.ciphertext)), decipher.final()]).toString('utf8');
}

export function createAccountConversationStore({ pool, encryptionKey } = {}) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') {
    throw new TypeError('PostgreSQL pool with query/connect required.');
  }
  const key = keyFromEnvironment(encryptionKey);

  async function create(accountId, input = {}) {
    if (typeof input.module !== 'string' || !MODULE.test(input.module)) {
      throw Object.assign(new TypeError('Module de conversation invalide.'), { status: 400 });
    }
    const title = typeof input.title === 'string' && input.title.trim()
      ? input.title.trim().slice(0, MAX_TITLE_CHARS) : 'Nouvelle conversation';
    const id = crypto.randomUUID();
    const result = await pool.query(
      `INSERT INTO baye_conversations (id, account_id, module, title)
       VALUES ($1, $2, $3, $4)
       RETURNING id, module, title, message_count, created_at, updated_at`,
      [id, accountId, input.module, title],
    );
    return result.rows[0];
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

  async function get(accountId, conversationId) {
    assertId(conversationId, 'Identifiant de conversation');
    const found = await pool.query(
      `SELECT id, module, title, message_count, created_at, updated_at
       FROM baye_conversations WHERE id = $1 AND account_id = $2 LIMIT 1`,
      [conversationId, accountId],
    );
    if (!found.rows[0]) return null;
    const rows = await pool.query(
      `SELECT sequence, role, ciphertext, nonce, auth_tag, created_at
       FROM baye_conversation_messages
       WHERE conversation_id = $1 AND account_id = $2
       ORDER BY sequence ASC`,
      [conversationId, accountId],
    );
    const messages = rows.rows.map((row) => ({
      role: row.role,
      content: decryptContent(key, accountId, conversationId, Number(row.sequence), row),
      createdAt: row.created_at,
    }));
    return { ...found.rows[0], messages };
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
        const encrypted = encryptContent(key, accountId, conversationId, sequence, messages[index].content);
        await client.query(
          `INSERT INTO baye_conversation_messages
           (account_id, conversation_id, sequence, role, ciphertext, nonce, auth_tag)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [accountId, conversationId, sequence, messages[index].role,
            encrypted.ciphertext, encrypted.nonce, encrypted.authTag],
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
