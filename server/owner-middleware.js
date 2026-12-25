import { OWNER_PERMISSIONS, hasBayePermission } from './owner-access.js';

export function createOwnerAuthenticator({ sessionManager } = {}) {
  return function authenticateBayeOwner(req, res, next) {
    if (!sessionManager?.configured) {
      return res.status(503).json({ error: 'Owner passphrase access is not configured.' });
    }

    const authorization = typeof req.get === 'function'
      ? req.get('authorization')
      : req.headers?.authorization;
    const principal = sessionManager.resolveSession(authorization);
    if (!principal) return res.status(401).json({ error: 'Session OWNER invalide ou expirée.' });

    req.bayePrincipal = Object.freeze({
      ...principal,
      permissions: OWNER_PERMISSIONS,
    });
    return next();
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
