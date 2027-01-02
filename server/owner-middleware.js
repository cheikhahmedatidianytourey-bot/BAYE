import { resolveOwnerPrincipal, hasBayePermission } from './owner-access.js';

export function createOwnerAuthenticator({ ownerTokenHash, ownerId } = {}) {
  return function authenticateBayeOwner(req, res, next) {
    if (typeof ownerTokenHash !== 'string' || !/^[a-f0-9]{64}$/i.test(ownerTokenHash)
        || typeof ownerId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,63}$/.test(ownerId)) {
      return res.status(503).json({ error: 'Owner access is not configured.' });
    }

    const authorization = typeof req.get === 'function'
      ? req.get('authorization')
      : req.headers?.authorization;
    const principal = resolveOwnerPrincipal({ authorization, ownerTokenHash, ownerId });
    if (!principal) return res.status(401).json({ error: 'Unauthorized' });

    req.bayePrincipal = principal;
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
