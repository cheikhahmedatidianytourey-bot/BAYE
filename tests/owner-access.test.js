import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { OWNER_PERMISSIONS, resolveOwnerPrincipal, createVerifiedAdminPrincipal, hasBayePermission } from '../server/owner-access.js';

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


test('OWNER bootstrap fails closed when the explicit owner identity is missing or malformed', () => {
  assert.equal(resolveOwnerPrincipal({ authorization: 'Bearer ' + token, ownerTokenHash: tokenHash }), null);
  assert.equal(resolveOwnerPrincipal({ authorization: 'Bearer ' + token, ownerTokenHash: tokenHash, ownerId: '  ' }), null);
  assert.equal(resolveOwnerPrincipal({ authorization: 'Bearer ' + token, ownerTokenHash: tokenHash, ownerId: 'owner\\nforged' }), null);
  assert.equal(resolveOwnerPrincipal({ authorization: 'Bearer ' + token, ownerTokenHash: tokenHash, ownerId: 'owner-test' })?.id, 'owner-test');
});


test('owner can read the admin registry but ordinary admins cannot', () => {
  const owner = resolveOwnerPrincipal({
    authorization: 'Bearer ' + token,
    ownerTokenHash: tokenHash,
    ownerId: 'owner-test',
  });
  assert.equal(hasBayePermission(owner, 'admins:read'), true);

  const admin = createVerifiedAdminPrincipal({
    id: 'staff-1',
    status: 'active',
    permissions: ['billing:read'],
  });
  assert.ok(admin);
  assert.equal(hasBayePermission(admin, 'admins:read'), false);
});
