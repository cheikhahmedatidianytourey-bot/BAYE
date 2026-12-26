import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const MIN_PHRASE_BYTES = 32;
const MAX_PHRASE_BYTES = 1024;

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

/**
 * Legacy OWNER phrase verifier.
 * This module intentionally cannot create, resolve, or revoke OWNER sessions.
 * The phrase is accepted only as one-time proof for migration to WebAuthn.
 */
export function createOwnerSessionManager({ credentialHash } = {}) {
  const credential = parseCredentialHash(credentialHash);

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

  return Object.freeze({
    configured: Boolean(credential),
    verifyPhrase,
  });
}
