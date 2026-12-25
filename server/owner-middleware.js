import { hasBayePermission } from './owner-access.js';

// The former phrase-only OWNER session authenticator is deliberately disabled.
// All OWNER access must go through owner-security.js (code + WebAuthn + PostgreSQL).
export function createOwnerAuthenticator() {
  return function rejectLegacyOwnerAuthentication(_req, res) {
    return res.status(503).json({
      error: 'L’authentification OWNER par phrase seule est désactivée. Utilisez le parcours code + passkey.',
    });
  };
}

export function requireBayePermission(permission) {
  return function authorizeBayePermission(req, res, next) {
    if (!hasBayePermission(req.bayePrincipal, permission)) {
      return res.status(403).json({ error: 'Forbidden', requiredPermission: permission });
    }
    return next();
  };
}
