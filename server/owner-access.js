export const OWNER_PERMISSIONS = Object.freeze([
  'system:manage', 'billing:manage', 'plans:manage', 'users:manage',
  'providers:manage', 'deployments:manage', 'security:manage',
  'admins:manage', 'audit:read',
]);

const VERIFIED_PRINCIPALS = new WeakSet();
export const ADMIN_ASSIGNABLE_PERMISSIONS = Object.freeze([
  'billing:read', 'billing:manage', 'plans:read', 'plans:manage',
  'users:read', 'users:support', 'providers:read', 'audit:read',
]);
const ADMIN_PERMISSION_SET = new Set(ADMIN_ASSIGNABLE_PERMISSIONS);

export function createVerifiedOwnerPrincipal(ownerId = 'primary-owner') {
  const principal = Object.freeze({
    id: typeof ownerId === 'string' && ownerId.trim() ? ownerId : 'primary-owner',
    role: 'owner',
    permissions: OWNER_PERMISSIONS,
  });
  VERIFIED_PRINCIPALS.add(principal);
  return principal;
}

// The former static owner bearer-token path is deliberately disabled.
export function resolveOwnerPrincipal() {
  return null;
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
