import crypto from 'node:crypto';

export const OWNER_PERMISSIONS = Object.freeze([
  'system:manage', 'billing:manage', 'plans:manage', 'users:manage',
  'providers:manage', 'deployments:manage', 'security:manage',
  'admins:manage', 'admins:read', 'audit:read',
]);

const VERIFIED_PRINCIPALS = new WeakSet();
export const ADMIN_ASSIGNABLE_PERMISSIONS = Object.freeze([
  'billing:read', 'billing:manage', 'plans:read', 'plans:manage',
  'users:read', 'users:support', 'providers:read', 'audit:read',
]);
const ADMIN_PERMISSION_SET = new Set(ADMIN_ASSIGNABLE_PERMISSIONS);

function validHash(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

export function resolveOwnerPrincipal({ authorization, ownerTokenHash, ownerId } = {}) {
  if (!validHash(ownerTokenHash) || typeof authorization !== 'string'
      || typeof ownerId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,63}$/.test(ownerId)) return null;
  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match || match[1].length < 32) return null;
  const suppliedHash = crypto.createHash('sha256').update(match[1], 'utf8').digest();
  const expectedHash = Buffer.from(ownerTokenHash, 'hex');
  if (!crypto.timingSafeEqual(suppliedHash, expectedHash)) return null;
  const principal = Object.freeze({
    id: ownerId,
    role: 'owner',
    permissions: OWNER_PERMISSIONS,
  });
  VERIFIED_PRINCIPALS.add(principal);
  return principal;
}

// Called only by trusted server code with an active row read from PostgreSQL.
export function createVerifiedAdminPrincipal(record) {
  if (!record || typeof record.id !== 'string' || record.status !== 'active'
      || !Array.isArray(record.permissions)
      || record.permissions.some((permission) => !ADMIN_PERMISSION_SET.has(permission))) return null;
  const principal = Object.freeze({
    id: record.id,
    role: 'admin',
    permissions: Object.freeze([...new Set(record.permissions)]),
  });
  VERIFIED_PRINCIPALS.add(principal);
  return principal;
}

export function hasBayePermission(principal, permission) {
  if (!principal || typeof permission !== 'string' || !VERIFIED_PRINCIPALS.has(principal)) return false;
  if (principal.role === 'owner') return OWNER_PERMISSIONS.includes(permission);
  return principal.role === 'admin' && ADMIN_PERMISSION_SET.has(permission)
    && principal.permissions.includes(permission);
}
