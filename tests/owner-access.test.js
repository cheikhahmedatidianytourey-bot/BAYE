import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { OWNER_PERMISSIONS, resolveOwnerPrincipal, hasBayePermission } from '../server/owner-access.js';

const token = 'baye-owner-test-secret-with-at-least-32-characters';
const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

test('legacy static owner bearer tokens are disabled', () => {
  assert.equal(resolveOwnerPrincipal({
    authorization: 'Bearer ' + token,
    ownerTokenHash: tokenHash,
    ownerId: 'owner-test',
  }), null);
  assert.equal(resolveOwnerPrincipal({
    authorization: 'Bearer malformed',
    ownerTokenHash: tokenHash,
  }), null);
});

test('unverified owner and admin objects cannot receive permissions by claiming a role', () => {
  const admin = { id: 'staff-1', role: 'admin', permissions: ['billing:read', 'billing:manage'] };
  const forgedOwner = { id: 'attacker', role: 'owner', permissions: OWNER_PERMISSIONS };
  assert.equal(hasBayePermission(admin, 'billing:read'), false);
  assert.equal(hasBayePermission(admin, 'billing:manage'), false);
  assert.equal(hasBayePermission(forgedOwner, 'billing:manage'), false);
  assert.equal(hasBayePermission(admin, 'security:manage'), false);
  assert.equal(hasBayePermission(admin, 'system:manage'), false);
  assert.equal(hasBayePermission({ role: 'user', permissions: OWNER_PERMISSIONS }, 'billing:manage'), false);
});
