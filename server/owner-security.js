import crypto from 'node:crypto';
import { promisify } from 'node:util';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import { createVerifiedOwnerPrincipal } from './owner-access.js';

const scrypt = promisify(crypto.scrypt);
const CODE_MIN_BYTES = 8;
const CODE_MAX_BYTES = 128;
const HASH_BYTES = 64;
const SCRYPT_OPTIONS = Object.freeze({ N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const SESSION_TTL_MS = 15 * 60 * 1000;
const PREAUTH_TTL_MS = 5 * 60 * 1000;
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 1000;
const CLEANUP_BATCH_SIZE = 250;

function validCode(value) {
  if (typeof value !== 'string') return false;
  const length = Buffer.byteLength(value, 'utf8');
  return length >= CODE_MIN_BYTES && length <= CODE_MAX_BYTES && !/[\u0000-\u001f\u007f]/.test(value);
}

async function hashCode(value) {
  if (!validCode(value)) throw new TypeError('Le code secret doit contenir entre 8 et 128 octets.');
  const salt = crypto.randomBytes(16);
  const bytes = Buffer.from(value, 'utf8');
  try {
    const digest = await scrypt(bytes, salt, HASH_BYTES, SCRYPT_OPTIONS);
    return { salt, digest };
  } finally {
    bytes.fill(0);
  }
}

async function verifyCode(value, salt, expected) {
  if (!validCode(value) || !Buffer.isBuffer(salt) || !Buffer.isBuffer(expected)
      || salt.length !== 16 || expected.length !== HASH_BYTES) return false;
  const bytes = Buffer.from(value, 'utf8');
  try {
    const actual = await scrypt(bytes, salt, HASH_BYTES, SCRYPT_OPTIONS);
    return crypto.timingSafeEqual(actual, expected);
  } finally {
    bytes.fill(0);
  }
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

function readBearer(value) {
  if (typeof value !== 'string') return null;
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(value);
  return match ? match[1] : null;
}

function safeLabel(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const clean = value.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80);
  return clean || fallback;
}

function buildRelyingParty({ rpID, expectedOrigin }) {
  const cleanRPID = typeof rpID === 'string' ? rpID.trim().toLowerCase() : '';
  const cleanOrigin = typeof expectedOrigin === 'string' ? expectedOrigin.trim() : '';
  let parsed;
  try { parsed = new URL(cleanOrigin); } catch { throw new TypeError('Origine WebAuthn invalide.'); }
  if (!cleanRPID || parsed.protocol !== 'https:' || parsed.origin !== cleanOrigin
      || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash
      || !(parsed.hostname === cleanRPID || parsed.hostname.endsWith('.' + cleanRPID))) {
    throw new TypeError('Configuration WebAuthn refusée : RP ID et origine HTTPS doivent correspondre.');
  }
  return { rpID: cleanRPID, expectedOrigin: cleanOrigin };
}

export function createOwnerSecurityStore({
  pool,
  ownerId = 'primary-owner',
  rpID = 'baye-app.onrender.com',
  expectedOrigin = 'https://baye-app.onrender.com',
  clock = () => Date.now(),
  webauthn = null,
} = {}) {
  if (!pool || typeof pool.query !== 'function' || typeof pool.connect !== 'function') {
    throw new TypeError('A PostgreSQL pool is required for BAYE OWNER security.');
  }
  if (typeof ownerId !== 'string' || !ownerId.trim() || ownerId.length > 160) {
    throw new TypeError('Identifiant OWNER invalide.');
  }

  const webauthnFunctions = webauthn || {
    generateRegistrationOptions,
    verifyRegistrationResponse,
    generateAuthenticationOptions,
    verifyAuthenticationResponse,
  };
  for (const name of [
    'generateRegistrationOptions',
    'verifyRegistrationResponse',
    'generateAuthenticationOptions',
    'verifyAuthenticationResponse',
  ]) {
    if (typeof webauthnFunctions[name] !== 'function') {
      throw new TypeError('Invalid WebAuthn adapter.');
    }
  }

  const relyingParty = buildRelyingParty({ rpID, expectedOrigin });
  let lastCleanupAt = null;
  let cleanupInFlight = null;

  async function purgeExpiredArtifacts({ force = false } = {}) {
    const now = clock();
    if (!force && lastCleanupAt !== null && now - lastCleanupAt < CLEANUP_INTERVAL_MS) {
      return { skipped: true, preauthDeleted: 0, challengesDeleted: 0 };
    }
    if (cleanupInFlight) return cleanupInFlight;

    lastCleanupAt = now;
    cleanupInFlight = (async () => {
      const preauth = await pool.query(
        'WITH stale AS (SELECT token_hash FROM baye_owner_preauth ' +
        'WHERE owner_id = $1 AND (expires_at <= NOW() OR ' +
        '(consumed_at IS NOT NULL AND consumed_at <= NOW() - INTERVAL \'1 day\')) ' +
        'ORDER BY expires_at ASC LIMIT $2) ' +
        'DELETE FROM baye_owner_preauth target USING stale ' +
        'WHERE target.token_hash = stale.token_hash RETURNING target.token_hash',
        [ownerId, CLEANUP_BATCH_SIZE],
      );
      const challenges = await pool.query(
        'WITH stale AS (SELECT id FROM baye_owner_challenges ' +
        'WHERE owner_id = $1 AND (expires_at <= NOW() OR ' +
        '(consumed_at IS NOT NULL AND consumed_at <= NOW() - INTERVAL \'1 day\')) ' +
        'ORDER BY expires_at ASC LIMIT $2) ' +
        'DELETE FROM baye_owner_challenges target USING stale ' +
        'WHERE target.id = stale.id RETURNING target.id',
        [ownerId, CLEANUP_BATCH_SIZE],
      );
      return {
        skipped: false,
        preauthDeleted: preauth.rowCount || 0,
        challengesDeleted: challenges.rowCount || 0,
      };
    })().finally(() => {
      cleanupInFlight = null;
    });
    return cleanupInFlight;
  }

  async function maybePurgeExpiredArtifacts() {
    try {
      return await purgeExpiredArtifacts();
    } catch {
      // Cleanup is best-effort and must never turn a valid authentication into an outage.
      return null;
    }
  }
  const principal = () => createVerifiedOwnerPrincipal(ownerId);
  const ownerUserId = new Uint8Array(crypto.createHash('sha256').update(ownerId).digest().subarray(0, 32));

  async function getSecurityStatus() {
    await maybePurgeExpiredArtifacts();
    const result = await pool.query(
      'SELECT EXISTS (SELECT 1 FROM baye_owner_security WHERE owner_id = $1) AS initialized, ' +
      '(SELECT COUNT(*)::int FROM baye_owner_passkeys WHERE owner_id = $1 AND status = \'active\') AS active_passkeys',
      [ownerId],
    );
    const row = result.rows[0] || {};
    return {
      initialized: row.initialized === true,
      activePasskeys: Number(row.active_passkeys || 0),
      requiresEnrollment: row.initialized !== true,
    };
  }

  async function persistChallenge({ challenge, purpose, contextHash = null }) {
    await maybePurgeExpiredArtifacts();
    const id = crypto.randomUUID();
    await pool.query(
      'INSERT INTO baye_owner_challenges (id, owner_id, challenge, purpose, context_hash, expires_at) ' +
      'VALUES ($1, $2, $3, $4, $5, NOW() + INTERVAL \'5 minutes\')',
      [id, ownerId, challenge, purpose, contextHash],
    );
    return id;
  }

  async function consumeChallenge(client, { id, purpose, contextHash = null }) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return null;
    const result = await client.query(
      'UPDATE baye_owner_challenges SET consumed_at = NOW() ' +
      'WHERE id = $1 AND owner_id = $2 AND purpose = $3 AND context_hash IS NOT DISTINCT FROM $4 ' +
      'AND consumed_at IS NULL AND expires_at > NOW() RETURNING challenge',
      [id, ownerId, purpose, contextHash],
    );
    return result.rows[0]?.challenge || null;
  }

  async function makeSession(passkeyId) {
    const sessionToken = crypto.randomBytes(32).toString('base64url');
    const expiresInSeconds = SESSION_TTL_MS / 1000;
    await pool.query(
      'INSERT INTO baye_owner_sessions (token_hash, owner_id, passkey_id, expires_at) ' +
      'VALUES ($1, $2, $3, NOW() + INTERVAL \'15 minutes\')',
      [tokenHash(sessionToken), ownerId, passkeyId],
    );
    return { sessionToken, expiresInSeconds };
  }

  async function startInitialEnrollment({ legacyPhrase, verifyLegacyPhrase, label } = {}) {
    if (typeof verifyLegacyPhrase !== 'function' || typeof legacyPhrase !== 'string') {
      return { status: 'unauthorized' };
    }
    const status = await getSecurityStatus();
    if (status.initialized || status.activePasskeys > 0) return { status: 'already-initialized' };
    const legacyAccepted = await verifyLegacyPhrase(legacyPhrase);
    if (!legacyAccepted) return { status: 'unauthorized' };

    // Recheck before issuing a challenge. The final insert is serialized by an advisory transaction lock.
    const latest = await getSecurityStatus();
    if (latest.initialized || latest.activePasskeys > 0) return { status: 'already-initialized' };

    const options = await webauthnFunctions.generateRegistrationOptions({
      rpName: 'BAYE OWNER',
      rpID: relyingParty.rpID,
      userID: ownerUserId,
      userName: ownerId,
      userDisplayName: 'BAYE — Propriétaire',
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        userVerification: 'required',
      },
      excludeCredentials: [],
    });
    const ceremonyId = await persistChallenge({ challenge: options.challenge, purpose: 'initial-enrollment' });
    return { status: 'ok', ceremonyId, options, label: safeLabel(label, 'Téléphone principal') };
  }

  async function finishInitialEnrollment({ ceremonyId, response, newPassphrase, label = 'Téléphone principal' } = {}) {
    if (!validCode(newPassphrase) || !response || typeof response !== 'object') {
      return { status: 'invalid-input' };
    }

    const client = await pool.connect();
    let expectedChallenge = null;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['baye-owner-security:' + ownerId]);
      const existing = await client.query(
        'SELECT owner_id FROM baye_owner_security WHERE owner_id = $1 FOR UPDATE', [ownerId],
      );
      if (existing.rows.length) {
        await client.query('ROLLBACK');
        return { status: 'already-initialized' };
      }
      expectedChallenge = await consumeChallenge(client, {
        id: ceremonyId, purpose: 'initial-enrollment',
      });
      if (!expectedChallenge) {
        await client.query('ROLLBACK');
        return { status: 'challenge-invalid' };
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    let verification;
    try {
      verification = await webauthnFunctions.verifyRegistrationResponse({
        response,
        expectedChallenge,
        expectedOrigin: relyingParty.expectedOrigin,
        expectedRPID: relyingParty.rpID,
        requireUserVerification: true,
      });
    } catch {
      return { status: 'verification-failed' };
    }
    if (!verification.verified) {
      return { status: 'verification-failed' };
    }
    if (verification.registrationInfo?.userVerified !== true) {
      return { status: 'user-verification-required' };
    }

    const registration = verification.registrationInfo;
    const credential = registration?.credential;
    if (!credential?.id || !credential.publicKey || !Number.isSafeInteger(credential.counter)) {
      return { status: 'credential-invalid' };
    }
    const newCode = await hashCode(newPassphrase);
    const passkeyId = crypto.randomUUID();
    const passkeyLabel = safeLabel(label, 'Téléphone principal');
    const transports = Array.isArray(credential.transports) ? credential.transports : [];

    const saveClient = await pool.connect();
    try {
      await saveClient.query('BEGIN');
      await saveClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['baye-owner-security:' + ownerId]);
      const inserted = await saveClient.query(
        'INSERT INTO baye_owner_security (owner_id, passphrase_salt, passphrase_hash) ' +
        'VALUES ($1, $2, $3) ON CONFLICT (owner_id) DO NOTHING RETURNING owner_id',
        [ownerId, newCode.salt, newCode.digest],
      );
      if (!inserted.rows.length) {
        await saveClient.query('ROLLBACK');
        return { status: 'already-initialized' };
      }
      await saveClient.query(
        'INSERT INTO baye_owner_passkeys ' +
        '(id, owner_id, credential_id, public_key, counter, transports, device_type, backed_up, label) ' +
        'VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9)',
        [passkeyId, ownerId, credential.id, Buffer.from(credential.publicKey), credential.counter,
          transports, registration.credentialDeviceType || 'singleDevice',
          registration.credentialBackedUp === true, passkeyLabel],
      );
      await saveClient.query(
        'INSERT INTO baye_owner_audit (actor_id, actor_role, action, target_type, target_id, after_data) ' +
        'VALUES ($1, \'owner\', \'owner.security.enrolled\', \'security\', $2, $3::jsonb)',
        [ownerId, passkeyId, JSON.stringify({ label: passkeyLabel, deviceType: registration.credentialDeviceType || 'singleDevice' })],
      );
      await saveClient.query('COMMIT');
      return { status: 'ok', passkeyId, label: passkeyLabel };
    } catch (error) {
      await saveClient.query('ROLLBACK').catch(() => {});
      if (error?.code === '23505') return { status: 'credential-exists' };
      throw error;
    } finally {
      saveClient.release();
    }
  }

  async function beginLogin(passphrase) {
    await maybePurgeExpiredArtifacts();
    if (!validCode(passphrase)) return { status: 'invalid' };
    const result = await pool.query(
      'SELECT passphrase_salt, passphrase_hash, failed_attempts, locked_until ' +
      'FROM baye_owner_security WHERE owner_id = $1',
      [ownerId],
    );
    const row = result.rows[0];
    if (!row) return { status: 'not-enrolled' };
    if (row.locked_until && new Date(row.locked_until).getTime() > clock()) return { status: 'locked' };

    const accepted = await verifyCode(passphrase, row.passphrase_salt, row.passphrase_hash);
    if (!accepted) {
      await pool.query(
        'UPDATE baye_owner_security SET failed_attempts = failed_attempts + 1, ' +
        'locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN NOW() + INTERVAL \'15 minutes\' ELSE locked_until END, ' +
        'updated_at = NOW() WHERE owner_id = $1',
        [ownerId],
      );
      return { status: 'invalid' };
    }

    await pool.query(
      'UPDATE baye_owner_security SET failed_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE owner_id = $1',
      [ownerId],
    );
    const passkeys = await pool.query(
      'SELECT id FROM baye_owner_passkeys WHERE owner_id = $1 AND status = \'active\' LIMIT 1',
      [ownerId],
    );
    if (!passkeys.rows.length) return { status: 'no-active-passkey' };

    const preAuthToken = crypto.randomBytes(32).toString('base64url');
    await pool.query(
      'INSERT INTO baye_owner_preauth (token_hash, owner_id, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'5 minutes\')',
      [tokenHash(preAuthToken), ownerId],
    );
    return { status: 'ok', preAuthToken, expiresInSeconds: PREAUTH_TTL_MS / 1000 };
  }

  async function startAuthentication(preAuthToken) {
    if (typeof preAuthToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(preAuthToken)) {
      return { status: 'unauthorized' };
    }
    const preAuthHash = tokenHash(preAuthToken);
    const valid = await pool.query(
      'SELECT token_hash FROM baye_owner_preauth WHERE token_hash = $1 AND owner_id = $2 ' +
      'AND consumed_at IS NULL AND expires_at > NOW()',
      [preAuthHash, ownerId],
    );
    if (!valid.rows.length) return { status: 'unauthorized' };

    const result = await pool.query(
      'SELECT credential_id, transports FROM baye_owner_passkeys ' +
      'WHERE owner_id = $1 AND status = \'active\' ORDER BY created_at ASC',
      [ownerId],
    );
    if (!result.rows.length) return { status: 'no-active-passkey' };
    const options = await webauthnFunctions.generateAuthenticationOptions({
      rpID: relyingParty.rpID,
      allowCredentials: result.rows.map(row => ({
        id: row.credential_id,
        transports: Array.isArray(row.transports) ? row.transports : [],
      })),
      userVerification: 'required',
    });
    const ceremonyId = await persistChallenge({
      challenge: options.challenge, purpose: 'authentication', contextHash: preAuthHash,
    });
    return { status: 'ok', ceremonyId, options };
  }

  async function finishAuthentication({ preAuthToken, ceremonyId, response } = {}) {
    if (typeof preAuthToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(preAuthToken)
        || !response || typeof response.id !== 'string') return { status: 'invalid-input' };
    const preAuthHash = tokenHash(preAuthToken);
    const client = await pool.connect();
    let expectedChallenge = null;
    let passkey = null;
    try {
      await client.query('BEGIN');
      expectedChallenge = await consumeChallenge(client, {
        id: ceremonyId, purpose: 'authentication', contextHash: preAuthHash,
      });
      if (!expectedChallenge) {
        await client.query('ROLLBACK');
        return { status: 'challenge-invalid' };
      }
      const consumed = await client.query(
        'UPDATE baye_owner_preauth SET consumed_at = NOW() WHERE token_hash = $1 AND owner_id = $2 ' +
        'AND consumed_at IS NULL AND expires_at > NOW() RETURNING token_hash',
        [preAuthHash, ownerId],
      );
      if (!consumed.rows.length) {
        await client.query('ROLLBACK');
        return { status: 'preauth-expired' };
      }
      const found = await client.query(
        'SELECT id, credential_id, public_key, counter, transports FROM baye_owner_passkeys ' +
        'WHERE owner_id = $1 AND credential_id = $2 AND status = \'active\' FOR UPDATE',
        [ownerId, response.id],
      );
      passkey = found.rows[0] || null;
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    if (!passkey) return { status: 'credential-not-found' };

    let verification;
    try {
      verification = await webauthnFunctions.verifyAuthenticationResponse({
        response,
        expectedChallenge,
        expectedOrigin: relyingParty.expectedOrigin,
        expectedRPID: relyingParty.rpID,
        requireUserVerification: true,
        credential: {
          id: passkey.credential_id,
          publicKey: new Uint8Array(passkey.public_key),
          counter: Number(passkey.counter),
          transports: Array.isArray(passkey.transports) ? passkey.transports : [],
        },
      });
    } catch {
      return { status: 'verification-failed' };
    }
    if (!verification.verified) {
      return { status: 'verification-failed' };
    }
    if (verification.authenticationInfo?.userVerified !== true) {
      return { status: 'user-verification-required' };
    }

    const newCounter = Number(verification.authenticationInfo.newCounter);
    const counterUpdate = await pool.query(
      'UPDATE baye_owner_passkeys SET counter = $1, last_used_at = NOW() ' +
      'WHERE id = $2 AND owner_id = $3 AND status = \'active\' AND counter = $4',
      [newCounter, passkey.id, ownerId, Number(passkey.counter)],
    );
    if (counterUpdate.rowCount !== 1) return { status: 'counter-conflict' };

    const session = await makeSession(passkey.id);
    return { status: 'ok', ...session };
  }

  async function resolveSession(authorization) {
    const token = readBearer(authorization);
    if (!token) return null;
    const sessionHash = tokenHash(token);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        'SELECT s.passkey_id FROM baye_owner_sessions s ' +
        'JOIN baye_owner_passkeys p ON p.id = s.passkey_id AND p.owner_id = s.owner_id AND p.status = \'active\' ' +
        'WHERE s.token_hash = $1 AND s.owner_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW() ' +
        'FOR UPDATE OF s, p',
        [sessionHash, ownerId],
      );
      if (!result.rows.length) {
        await client.query('ROLLBACK');
        return null;
      }
      await client.query(
        'UPDATE baye_owner_sessions SET last_used_at = NOW() WHERE token_hash = $1 AND owner_id = $2 AND revoked_at IS NULL',
        [sessionHash, ownerId],
      );
      await client.query('COMMIT');
      return principal();
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function revokeSession(authorization) {
    const token = readBearer(authorization);
    if (!token) return false;
    const result = await pool.query(
      'UPDATE baye_owner_sessions SET revoked_at = NOW() WHERE token_hash = $1 AND owner_id = $2 ' +
      'AND revoked_at IS NULL RETURNING token_hash',
      [tokenHash(token), ownerId],
    );
    return result.rowCount === 1;
  }

  async function startAdditionalRegistration(authorization, label) {
    const token = readBearer(authorization);
    if (!token) return { status: 'unauthorized' };
    const sessionHash = tokenHash(token);
    const session = await pool.query(
      'SELECT s.token_hash FROM baye_owner_sessions s ' +
      'JOIN baye_owner_passkeys p ON p.id = s.passkey_id AND p.owner_id = s.owner_id AND p.status = \'active\' ' +
      'WHERE s.token_hash = $1 AND s.owner_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW()',
      [sessionHash, ownerId],
    );
    if (!session.rows.length) return { status: 'unauthorized' };
    const registered = await pool.query(
      'SELECT credential_id, transports FROM baye_owner_passkeys WHERE owner_id = $1 AND status = \'active\'',
      [ownerId],
    );
    const options = await webauthnFunctions.generateRegistrationOptions({
      rpName: 'BAYE OWNER',
      rpID: relyingParty.rpID,
      userID: ownerUserId,
      userName: ownerId,
      userDisplayName: 'BAYE — Propriétaire',
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        userVerification: 'required',
      },
      excludeCredentials: registered.rows.map(row => ({
        id: row.credential_id,
        transports: Array.isArray(row.transports) ? row.transports : [],
      })),
    });
    const ceremonyId = await persistChallenge({
      challenge: options.challenge, purpose: 'add-passkey', contextHash: sessionHash,
    });
    return { status: 'ok', ceremonyId, options, label: safeLabel(label, 'Appareil supplémentaire') };
  }

  async function finishAdditionalRegistration(authorization, { ceremonyId, response, label } = {}) {
    const token = readBearer(authorization);
    if (!token || !response || typeof response !== 'object') return { status: 'invalid-input' };
    const sessionHash = tokenHash(token);
    const client = await pool.connect();
    let expectedChallenge = null;
    try {
      await client.query('BEGIN');
      const session = await client.query(
        'SELECT s.token_hash FROM baye_owner_sessions s ' +
        'JOIN baye_owner_passkeys p ON p.id = s.passkey_id AND p.owner_id = s.owner_id AND p.status = \'active\' ' +
        'WHERE s.token_hash = $1 AND s.owner_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW() FOR UPDATE OF s',
        [sessionHash, ownerId],
      );
      if (!session.rows.length) {
        await client.query('ROLLBACK');
        return { status: 'unauthorized' };
      }
      expectedChallenge = await consumeChallenge(client, {
        id: ceremonyId, purpose: 'add-passkey', contextHash: sessionHash,
      });
      if (!expectedChallenge) {
        await client.query('ROLLBACK');
        return { status: 'challenge-invalid' };
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }

    let verification;
    try {
      verification = await webauthnFunctions.verifyRegistrationResponse({
        response,
        expectedChallenge,
        expectedOrigin: relyingParty.expectedOrigin,
        expectedRPID: relyingParty.rpID,
        requireUserVerification: true,
      });
    } catch {
      return { status: 'verification-failed' };
    }
    if (!verification.verified) {
      return { status: 'verification-failed' };
    }
    if (verification.registrationInfo?.userVerified !== true) {
      return { status: 'user-verification-required' };
    }
    const info = verification.registrationInfo;
    const credential = info?.credential;
    if (!credential?.id || !credential.publicKey || !Number.isSafeInteger(credential.counter)) {
      return { status: 'credential-invalid' };
    }
    const id = crypto.randomUUID();
    const cleanLabel = safeLabel(label, 'Appareil supplémentaire');
    const saveClient = await pool.connect();
    try {
      await saveClient.query('BEGIN');
      const activeSession = await saveClient.query(
        'SELECT s.token_hash FROM baye_owner_sessions s ' +
        'JOIN baye_owner_passkeys p ON p.id = s.passkey_id AND p.owner_id = s.owner_id AND p.status = \'active\' ' +
        'WHERE s.token_hash = $1 AND s.owner_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW() FOR UPDATE OF s',
        [sessionHash, ownerId],
      );
      if (!activeSession.rows.length) {
        await saveClient.query('ROLLBACK');
        return { status: 'unauthorized' };
      }
      await saveClient.query(
        'INSERT INTO baye_owner_passkeys ' +
        '(id, owner_id, credential_id, public_key, counter, transports, device_type, backed_up, label) ' +
        'VALUES ($1, $2, $3, $4, $5, $6::text[], $7, $8, $9)',
        [id, ownerId, credential.id, Buffer.from(credential.publicKey), credential.counter,
          Array.isArray(credential.transports) ? credential.transports : [],
          info.credentialDeviceType || 'singleDevice', info.credentialBackedUp === true, cleanLabel],
      );
      await saveClient.query(
        'INSERT INTO baye_owner_audit (actor_id, actor_role, action, target_type, target_id, after_data) ' +
        'VALUES ($1, \'owner\', \'owner.passkey.added\', \'passkey\', $2, $3::jsonb)',
        [ownerId, id, JSON.stringify({ label: cleanLabel, deviceType: info.credentialDeviceType || 'singleDevice' })],
      );
      await saveClient.query('COMMIT');
      return { status: 'ok', passkeyId: id, label: cleanLabel };
    } catch (error) {
      await saveClient.query('ROLLBACK').catch(() => {});
      if (error?.code === '23505') return { status: 'credential-exists' };
      throw error;
    } finally {
      saveClient.release();
    }
  }

  async function listPasskeys() {
    const result = await pool.query(
      'SELECT id, label, device_type, backed_up, status, created_at, last_used_at, revoked_at ' +
      'FROM baye_owner_passkeys WHERE owner_id = $1 ORDER BY created_at DESC LIMIT 50',
      [ownerId],
    );
    return result.rows.map(row => ({
      id: row.id,
      label: row.label,
      deviceType: row.device_type,
      backedUp: row.backed_up === true,
      status: row.status,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      revokedAt: row.revoked_at,
    }));
  }

  async function revokePasskey(authorization, passkeyId) {
    const token = readBearer(authorization);
    if (!token || typeof passkeyId !== 'string' || !/^[0-9a-f-]{36}$/i.test(passkeyId)) {
      return { status: 'invalid-input' };
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['baye-owner-security:' + ownerId]);
      const session = await client.query(
        'SELECT s.token_hash FROM baye_owner_sessions s ' +
        'JOIN baye_owner_passkeys p ON p.id = s.passkey_id AND p.owner_id = s.owner_id AND p.status = \'active\' ' +
        'WHERE s.token_hash = $1 AND s.owner_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW()',
        [tokenHash(token), ownerId],
      );
      if (!session.rows.length) {
        await client.query('ROLLBACK');
        return { status: 'unauthorized' };
      }
      const active = await client.query(
        'SELECT COUNT(*)::int AS count FROM baye_owner_passkeys WHERE owner_id = $1 AND status = \'active\'',
        [ownerId],
      );
      if (Number(active.rows[0]?.count || 0) <= 1) {
        await client.query('ROLLBACK');
        return { status: 'last-passkey' };
      }
      const updated = await client.query(
        'UPDATE baye_owner_passkeys SET status = \'revoked\', revoked_at = NOW() ' +
        'WHERE id = $1 AND owner_id = $2 AND status = \'active\' RETURNING id, label',
        [passkeyId, ownerId],
      );
      if (!updated.rows.length) {
        await client.query('ROLLBACK');
        return { status: 'not-found' };
      }
      await client.query(
        'UPDATE baye_owner_sessions SET revoked_at = NOW() WHERE passkey_id = $1 AND owner_id = $2 AND revoked_at IS NULL',
        [passkeyId, ownerId],
      );
      await client.query(
        'INSERT INTO baye_owner_audit (actor_id, actor_role, action, target_type, target_id, after_data) ' +
        'VALUES ($1, \'owner\', \'owner.passkey.revoked\', \'passkey\', $2, $3::jsonb)',
        [ownerId, passkeyId, JSON.stringify({ label: updated.rows[0].label })],
      );
      await client.query('COMMIT');
      return { status: 'ok', revoked: true };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  async function changePassphrase(authorization, currentPassphrase, newPassphrase) {
    const token = readBearer(authorization);
    if (!token || !validCode(currentPassphrase) || !validCode(newPassphrase)) return { status: 'invalid-input' };
    const session = await resolveSession('Bearer ' + token);
    if (!session) return { status: 'unauthorized' };
    const current = await pool.query(
      'SELECT passphrase_salt, passphrase_hash, failed_attempts, locked_until ' +
      'FROM baye_owner_security WHERE owner_id = $1',
      [ownerId],
    );
    const row = current.rows[0];
    if (!row) return { status: 'unauthorized' };
    if (row.locked_until && new Date(row.locked_until).getTime() > clock()) {
      return { status: 'locked' };
    }
    if (!(await verifyCode(currentPassphrase, row.passphrase_salt, row.passphrase_hash))) {
      const failure = await pool.query(
        'UPDATE baye_owner_security SET failed_attempts = failed_attempts + 1, ' +
        'locked_until = CASE WHEN failed_attempts + 1 >= 5 THEN NOW() + INTERVAL \'15 minutes\' ELSE locked_until END, ' +
        'updated_at = NOW() WHERE owner_id = $1 RETURNING failed_attempts',
        [ownerId],
      );
      return Number(failure.rows[0]?.failed_attempts || 0) >= 5
        ? { status: 'locked' }
        : { status: 'invalid-current-code' };
    }
    const replacement = await hashCode(newPassphrase);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['baye-owner-security:' + ownerId]);
      const activeSession = await client.query(
        'SELECT s.token_hash FROM baye_owner_sessions s ' +
        'JOIN baye_owner_passkeys p ON p.id = s.passkey_id AND p.owner_id = s.owner_id AND p.status = \'active\' ' +
        'WHERE s.token_hash = $1 AND s.owner_id = $2 AND s.revoked_at IS NULL AND s.expires_at > NOW() FOR UPDATE OF s',
        [tokenHash(token), ownerId],
      );
      if (!activeSession.rows.length) {
        await client.query('ROLLBACK');
        return { status: 'unauthorized' };
      }
      await client.query(
        'UPDATE baye_owner_security SET passphrase_salt = $1, passphrase_hash = $2, failed_attempts = 0, ' +
        'locked_until = NULL, updated_at = NOW() WHERE owner_id = $3',
        [replacement.salt, replacement.digest, ownerId],
      );
      await client.query(
        'UPDATE baye_owner_sessions SET revoked_at = NOW() WHERE owner_id = $1 AND revoked_at IS NULL',
        [ownerId],
      );
      await client.query(
        'INSERT INTO baye_owner_audit (actor_id, actor_role, action, target_type, target_id) ' +
        'VALUES ($1, \'owner\', \'owner.security.passphrase.changed\', \'security\', $1)',
        [ownerId],
      );
      await client.query('COMMIT');
      return { status: 'ok', sessionsRevoked: true };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  return Object.freeze({
    getSecurityStatus,
    purgeExpiredArtifacts,
    startInitialEnrollment,
    finishInitialEnrollment,
    beginLogin,
    startAuthentication,
    finishAuthentication,
    resolveSession,
    revokeSession,
    startAdditionalRegistration,
    finishAdditionalRegistration,
    listPasskeys,
    revokePasskey,
    changePassphrase,
  });
}

export function createOwnerSecurityAuthenticator({ store } = {}) {
  if (!store || typeof store.resolveSession !== 'function') {
    throw new TypeError('OWNER security store is required.');
  }
  return async function authenticateBayeOwner(req, res, next) {
    const authorization = typeof req.get === 'function'
      ? req.get('authorization')
      : req.headers?.authorization;
    try {
      const principal = await store.resolveSession(authorization);
      if (!principal) return res.status(401).json({ error: 'Session OWNER invalide ou expirée.' });
      req.bayePrincipal = principal;
      return next();
    } catch {
      return res.status(503).json({ error: 'Authentification OWNER momentanément indisponible.' });
    }
  };
}

export const OWNER_SECURITY_LIMITS = Object.freeze({
  codeMinBytes: CODE_MIN_BYTES,
  codeMaxBytes: CODE_MAX_BYTES,
  sessionTtlSeconds: SESSION_TTL_MS / 1000,
  preAuthTtlSeconds: PREAUTH_TTL_MS / 1000,
  challengeTtlSeconds: CHALLENGE_TTL_MS / 1000,
});
