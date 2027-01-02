import crypto from 'node:crypto';
import { resolveOwnerPrincipal } from './owner-access.js';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{40,100}$/;

function hashToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function asCredential(row) {
  return {
    id: row.credential_id,
    publicKey: Buffer.from(row.public_key),
    counter: Number(row.counter),
    transports: Array.isArray(row.transports) ? row.transports : [],
  };
}

export function createOwnerWebAuthnStore({ pool, ownerId } = {}) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') {
    throw new TypeError('A PostgreSQL pool is required.');
  }
  if (typeof ownerId !== 'string' || !ownerId.trim()) {
    throw new TypeError('A configured owner ID is required.');
  }

  async function getStatus() {
    const result = await pool.query(
      "SELECT COUNT(*)::int AS count FROM baye_owner_passkeys WHERE owner_id = $1 AND status = 'active'",
      [ownerId],
    );
    return { enrolled: Number(result.rows[0]?.count || 0) > 0 };
  }

  async function saveChallenge(purpose, challenge) {
    if (!['registration', 'authentication'].includes(purpose)
        || typeof challenge !== 'string' || challenge.length < 16 || challenge.length > 512) {
      throw new TypeError('Invalid WebAuthn challenge.');
    }
    await pool.query(
      "DELETE FROM baye_owner_webauthn_challenges WHERE owner_id = $1 AND (expires_at <= NOW() OR consumed_at IS NOT NULL) AND created_at < NOW() - INTERVAL '1 hour'",
      [ownerId],
    );
    await pool.query(
      'INSERT INTO baye_owner_webauthn_challenges (owner_id, purpose, challenge, expires_at) VALUES ($1, $2, $3, NOW() + INTERVAL \'5 minutes\')',
      [ownerId, purpose, challenge],
    );
  }

  async function consumeChallenge(purpose, challenge) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const selected = await client.query(
        `SELECT id FROM baye_owner_webauthn_challenges
          WHERE owner_id = $1 AND purpose = $2 AND challenge = $3
            AND consumed_at IS NULL AND expires_at > NOW()
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [ownerId, purpose, challenge],
      );
      if (!selected.rows[0]) {
        await client.query('ROLLBACK');
        return false;
      }
      await client.query(
        'UPDATE baye_owner_webauthn_challenges SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL',
        [selected.rows[0].id],
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function consumeEnrollmentAuthorization() {
    const result = await pool.query(
      `INSERT INTO baye_owner_enrollment_authorizations (owner_id, consumed_at)
       VALUES ($1, NOW())
       ON CONFLICT (owner_id) DO UPDATE
         SET consumed_at = NOW()
         WHERE baye_owner_enrollment_authorizations.consumed_at IS NULL
       RETURNING owner_id`,
      [ownerId],
    );
    return Boolean(result.rows[0]);
  }

  async function consumeEnrollmentAuthorizationAndSaveChallenge(challenge) {
    if (typeof challenge !== 'string' || challenge.length < 16 || challenge.length > 512) {
      throw new TypeError('Invalid WebAuthn challenge.');
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const authorization = await client.query(
        `INSERT INTO baye_owner_enrollment_authorizations (owner_id, consumed_at)
         VALUES ($1, NOW())
         ON CONFLICT (owner_id) DO UPDATE
           SET consumed_at = NOW()
           WHERE baye_owner_enrollment_authorizations.consumed_at IS NULL
         RETURNING owner_id`,
        [ownerId],
      );

      if (!authorization.rows[0]) {
        await client.query('ROLLBACK');
        return false;
      }

      const enrolled = await client.query(
        "SELECT id FROM baye_owner_passkeys WHERE owner_id = $1 AND status = 'active' LIMIT 1",
        [ownerId],
      );

      if (enrolled.rows.length) {
        await client.query('ROLLBACK');
        return false;
      }

      await client.query(
        "DELETE FROM baye_owner_webauthn_challenges WHERE owner_id = $1 AND (expires_at <= NOW() OR consumed_at IS NOT NULL) AND created_at < NOW() - INTERVAL '1 hour'",
        [ownerId],
      );

      await client.query(
        `INSERT INTO baye_owner_webauthn_challenges
          (owner_id, purpose, challenge, expires_at)
         VALUES ($1, 'registration', $2, NOW() + INTERVAL '5 minutes')`,
        [ownerId, challenge],
      );

      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function listActiveCredentials() {
    const result = await pool.query(
      "SELECT credential_id, public_key, counter, transports FROM baye_owner_passkeys WHERE owner_id = $1 AND status = 'active' ORDER BY created_at ASC",
      [ownerId],
    );
    return result.rows.map(asCredential);
  }

  async function getActiveCredential(credentialId) {
    if (typeof credentialId !== 'string' || credentialId.length < 8 || credentialId.length > 1024) return null;
    const result = await pool.query(
      "SELECT credential_id, public_key, counter, transports FROM baye_owner_passkeys WHERE owner_id = $1 AND credential_id = $2 AND status = 'active' LIMIT 1",
      [ownerId, credentialId],
    );
    return result.rows[0] ? asCredential(result.rows[0]) : null;
  }

  async function saveCredential(credential, deviceType, backedUp) {
    if (!credential || typeof credential.id !== 'string' || !Buffer.isBuffer(credential.publicKey)
        || !Number.isSafeInteger(credential.counter) || credential.counter < 0
        || !['singleDevice', 'multiDevice'].includes(deviceType)) {
      throw new TypeError('Invalid WebAuthn credential data.');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query(
        "SELECT id FROM baye_owner_passkeys WHERE owner_id = $1 AND status = 'active' LIMIT 1 FOR UPDATE",
        [ownerId],
      );
      if (existing.rows.length) {
        await client.query('ROLLBACK');
        return false;
      }
      await client.query(
        `INSERT INTO baye_owner_passkeys
          (owner_id, credential_id, public_key, counter, transports, device_type, backed_up)
         VALUES ($1, $2, $3, $4, $5::text[], $6, $7)`,
        [ownerId, credential.id, credential.publicKey, credential.counter,
          Array.isArray(credential.transports) ? credential.transports : [], deviceType, Boolean(backedUp)],
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error?.code === '23505') return false;
      throw error;
    } finally {
      client.release();
    }
  }

  async function updateCredentialCounter(credentialId, expectedCounter, counter) {
    if (!Number.isSafeInteger(expectedCounter) || expectedCounter < 0
        || !Number.isSafeInteger(counter) || counter < 0 || counter < expectedCounter) {
      throw new TypeError('Invalid authenticator counter.');
    }
    const result = await pool.query(
      `UPDATE baye_owner_passkeys SET counter = $4, last_used_at = NOW()
        WHERE owner_id = $1 AND credential_id = $2 AND status = 'active'
          AND counter = $3
        RETURNING id`,
      [ownerId, credentialId, expectedCounter, counter],
    );
    return Boolean(result.rows[0]);
  }

  async function createSession() {
    const token = crypto.randomBytes(32).toString('base64url');
    await pool.query(
      "DELETE FROM baye_owner_sessions WHERE owner_id = $1 AND (expires_at <= NOW() OR revoked_at IS NOT NULL) AND created_at < NOW() - INTERVAL '1 day'",
      [ownerId],
    );
    await pool.query(
      'INSERT INTO baye_owner_sessions (owner_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'10 minutes\')',
      [ownerId, hashToken(token)],
    );
    return { token, expiresIn: 600 };
  }

  async function authenticateSession(token) {
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return null;
    const tokenHash = hashToken(token);
    const result = await pool.query(
      `UPDATE baye_owner_sessions SET last_used_at = NOW()
        WHERE owner_id = $1 AND token_hash = $2 AND revoked_at IS NULL AND expires_at > NOW()
        RETURNING id`,
      [ownerId, tokenHash],
    );
    return result.rows[0] ? resolveOwnerPrincipal({
      authorization: 'Bearer ' + token,
      ownerTokenHash: tokenHash,
      ownerId,
    }) : null;
  }

  async function revokeSession(token) {
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return false;
    const result = await pool.query(
      'UPDATE baye_owner_sessions SET revoked_at = NOW() WHERE owner_id = $1 AND token_hash = $2 AND revoked_at IS NULL RETURNING id',
      [ownerId, hashToken(token)],
    );
    return Boolean(result.rows[0]);
  }

  return Object.freeze({
    getStatus, saveChallenge, consumeChallenge, consumeEnrollmentAuthorization,
    consumeEnrollmentAuthorizationAndSaveChallenge, listActiveCredentials,
    getActiveCredential, saveCredential, updateCredentialCounter,
    createSession, authenticateSession, revokeSession,
  });
}

export function createOwnerSessionAuthenticator({ store } = {}) {
  if (!store || typeof store.authenticateSession !== 'function') {
    throw new TypeError('Owner WebAuthn session store is required.');
  }
  return async function authenticateOwnerSession(req, res, next) {
    const authorization = typeof req.get === 'function' ? req.get('authorization') : req.headers?.authorization;
    const match = typeof authorization === 'string' ? /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(authorization) : null;
    if (!match) return res.status(401).json({ error: 'Session OWNER WebAuthn requise.' });
    try {
      const principal = await store.authenticateSession(match[1]);
      if (!principal) return res.status(401).json({ error: 'Session OWNER invalide ou expirée.' });
      req.bayePrincipal = principal;
      req.bayeOwnerSessionToken = match[1];
      return next();
    } catch {
      return res.status(503).json({ error: 'Vérification de session OWNER indisponible.' });
    }
  };
}
