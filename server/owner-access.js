import crypto from 'node:crypto';

export const OWNER_PERMISSIONS = Object.freeze([
  'system:manage',
  'billing:manage',
  'plans:manage',
  'users:manage',
  'providers:manage',
  'deployments:manage',
  'security:manage',
  'admins:manage',
  'audit:read',
]);

function validHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

export function resolveOwnerPrincipal({ authorization, ownerTokenHash, ownerId = 'primary-owner' } = {}) {
  if (!validHash(ownerTokenHash) || typeof authorization !== 'string') return null;
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match || match[1].length < 32) return null;

  const suppliedHash = crypto.createHash('sha256').update(match[1], 'utf8').digest();
  const expectedHash = Buffer.from(ownerTokenHash, 'hex');
  if (!crypto.timingSafeEqual(suppliedHash, expectedHash)) return null;

  return Object.freeze({
    id: typeof ownerId === 'string' && ownerId.trim() ? ownerId : 'primary-owner',
    role: 'owner',
    permissions: OWNER_PERMISSIONS,
  });
}

export function hasBayePermission(principal, permission) {
  if (!principal || typeof permission !== 'string') return false;
  if (principal.role === 'owner') {
    return OWNER_PERMISSIONS.includes(permission);
  }
  return principal.role === 'admin'
    && Array.isArray(principal.permissions)
    && principal.permissions.includes(permission)
    && !OWNER_PERMISSIONS.includes(permission);
}
