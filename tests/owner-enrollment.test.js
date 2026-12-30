import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyOwnerEnrollmentToken } from '../server/owner-enrollment.js';

const token = 'baye-owner-enrollment-test-token-32-characters-minimum';
const hash = crypto.createHash('sha256').update(token, 'utf8').digest('hex');

test('OWNER enrollment token accepts only the matching independent secret', () => {
  assert.equal(verifyOwnerEnrollmentToken(token, hash), true);
  assert.equal(verifyOwnerEnrollmentToken('different-owner-enrollment-token-32-characters', hash), false);
});

test('OWNER enrollment token rejects missing, short, oversized, or malformed values', () => {
  assert.equal(verifyOwnerEnrollmentToken(undefined, hash), false);
  assert.equal(verifyOwnerEnrollmentToken('too-short', hash), false);
  assert.equal(verifyOwnerEnrollmentToken('x'.repeat(257), hash), false);
  assert.equal(verifyOwnerEnrollmentToken(token, 'invalid'), false);
  assert.equal(verifyOwnerEnrollmentToken(token, 'g'.repeat(64)), false);
});
