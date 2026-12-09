import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { OWNER_PERMISSIONS, resolveOwnerPrincipal, hasBayePermission } from '../server/owner-access.js';

const token = 'baye-owner-test-secret-with-at-least-32-characters';
const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

test('valid owner credential resolves to the protected owner role', () => {
  const principal = resolveOwnerPrincipal({
    authorization: 'Bearer ' + token,
    ownerTokenHash: tokenHash,
    ownerId: 'owner-test',
  });
  assert.equal(principal.role, 'owner');
  assert.equal(principal.id, 'owner-test');
  assert.deepEqual(principal.permissions, OWNER_PERMISSIONS);
  assert.equal(hasBayePermission(principal, 'billing:manage'), true);
  assert.equal(hasBayePermission(principal, 'security:manage'), true);
});

test('missing, malformed, short, or incorrect credentials fail closed', () => {
  assert.equal(resolveOwnerPrincipal({ ownerTokenHash: tokenHash }), null);
  assert.equal(resolveOwnerPrincipal({ authorization: 'Basic ' + token, ownerTokenHash: tokenHash }), null);
  assert.equal(resolveOwnerPrincipal({ authorization: 'Bearer short', ownerTokenHash: tokenHash }), null);
  assert.equal(resolveOwnerPrincipal({ authorization: 'Bearer ' + token, ownerTokenHash: 'invalid' }), null);
  assert.equal(resolveOwnerPrincipal({ authorization: 'Bearer wrong-secret-with-at-least-32-characters', ownerTokenHash: tokenHash }), null);
});

test('admin principals cannot inherit owner-only permissions', () => {
  const admin = { id: 'staff-1', role: 'admin', permissions: ['billing:read', 'billing:manage'] };
  assert.equal(hasBayePermission(admin, 'billing:read'), true);
  assert.equal(hasBayePermission(admin, 'billing:manage'), true);
  assert.equal(hasBayePermission(admin, 'security:manage'), false);
  assert.equal(hasBayePermission(admin, 'system:manage'), false);
  assert.equal(hasBayePermission({ role: 'user', permissions: OWNER_PERMISSIONS }, 'billing:manage'), false);
});
