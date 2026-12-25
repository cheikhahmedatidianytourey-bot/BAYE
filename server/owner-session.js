import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { createVerifiedOwnerPrincipal } from './owner-access.js';

const scrypt = promisify(crypto.scrypt);
const SESSION_TTL_MS = 15 * 60 * 1000;
const MIN_PHRASE_BYTES = 32;
const MAX_PHRASE_BYTES = 1024;

function parseSessionKey(authorization) {
  if (typeof authorization !== 'string') return null;
  const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
  if (!match) return null;
  return crypto.createHash('sha256').update(match[1]).digest('hex');
}

function parseCredentialHash(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const hashHex = parts[5];
  if (!Number.isSafeInteger(N) || N < 16384 || N > 65536 || (N & (N - 1)) !== 0
      || r !== 8 || p !== 1 || !/^[a-f0-9]{32,128}$/i.test(saltHex)
      || !/^[a-f0-9]{128}$/i.test(hashHex)) return null;
  return { N, r, p, salt: Buffer.from(saltHex, 'hex'), expected: Buffer.from(hashHex, 'hex') };
}

export function createOwnerSessionManager({ credentialHash, ownerId = 'primary-owner', clock = () => Date.now() } = {}) {
  const credential = parseCredentialHash(credentialHash);
  const sessions = new Map();

  function pruneExpired(now = clock()) {
    for (const [key, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(key);
    }
  }

  async function verifyPhrase(phrase) {
    if (!credential || typeof phrase !== 'string') return false;
    const phraseBytes = Buffer.from(phrase, 'utf8');
    if (phraseBytes.length < MIN_PHRASE_BYTES || phraseBytes.length > MAX_PHRASE_BYTES) {
      phraseBytes.fill(0);
      return false;
    }
    try {
      const supplied = await scrypt(phraseBytes, credential.salt, credential.expected.length, {
        N: credential.N, r: credential.r, p: credential.p, maxmem: 128 * 1024 * 1024,
      });
      return crypto.timingSafeEqual(supplied, credential.expected);
    } finally {
      phraseBytes.fill(0);
    }
  }

  async function createSession(phrase) {
    if (!(await verifyPhrase(phrase))) return null;

    pruneExpired();
    if (sessions.size >= 10000) return null;
    const sessionToken = crypto.randomBytes(32).toString('base64url');
    const sessionKey = crypto.createHash('sha256').update(sessionToken).digest('hex');
    const expiresAt = clock() + SESSION_TTL_MS;
    sessions.set(sessionKey, {
      principal: createVerifiedOwnerPrincipal(ownerId),
      expiresAt,
    });
    return { sessionToken, expiresInSeconds: SESSION_TTL_MS / 1000, expiresAt };
  }

  function resolveSession(authorization) {
    const sessionKey = parseSessionKey(authorization);
    if (!sessionKey) return null;
    const currentTime = clock();
    pruneExpired(currentTime);
    const session = sessions.get(sessionKey);
    if (!session || session.expiresAt <= currentTime) {
      sessions.delete(sessionKey);
      return null;
    }
    return session.principal;
  }

  function revokeSession(authorization) {
    const sessionKey = parseSessionKey(authorization);
    if (!sessionKey) return false;
    pruneExpired();
    return sessions.delete(sessionKey);
  }

  return Object.freeze({
    configured: Boolean(credential),
    createSession,
    verifyPhrase,
    resolveSession,
    revokeSession,
  });
}

export const OWNER_SESSION_TTL_SECONDS = SESSION_TTL_MS / 1000;
