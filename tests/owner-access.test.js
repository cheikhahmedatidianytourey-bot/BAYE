import test from 'node:test';
import assert from 'node:assert/strict';
import { OWNER_PERMISSIONS, resolveOwnerPrincipal, hasBayePermission } from '../server/owner-access.js';

test('legacy static owner bearer tokens are disabled', () => {
  assert.equal(resolveOwnerPrincipal({
    authorization: 'Bearer legacy-token-placeholder',
    ownerTokenHash: 'a'.repeat(64),
    ownerId: 'owner-test',
  }), null);
  assert.equal(resolveOwnerPrincipal({
    authorization: 'Bearer malformed',
    ownerTokenHash: 'a'.repeat(64),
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
