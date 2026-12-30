import crypto from 'node:crypto';

const HASH_PATTERN = /^[a-f0-9]{64}$/i;

export function verifyOwnerEnrollmentToken(token, expectedHash) {
  if (typeof token !== 'string' || token.length < 32 || token.length > 256
      || !HASH_PATTERN.test(expectedHash || '')) return false;
  const supplied = crypto.createHash('sha256').update(token, 'utf8').digest();
  const expected = Buffer.from(expectedHash, 'hex');
  return crypto.timingSafeEqual(supplied, expected);
}
