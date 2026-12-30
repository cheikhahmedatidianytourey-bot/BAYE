import crypto from 'node:crypto';

const DEFAULT_WINDOW_MS = 5 * 60_000;
const DEFAULT_MAX = 8;

export function createPostgresOwnerRateLimiter({ pool, windowMs = DEFAULT_WINDOW_MS, max = DEFAULT_MAX } = {}) {
  if (!Number.isSafeInteger(windowMs) || windowMs < 1_000 || windowMs > 60 * 60_000) throw new TypeError('A valid OWNER rate-limit window is required.');
  if (!Number.isSafeInteger(max) || max < 1 || max > 100) throw new TypeError('A valid OWNER rate-limit maximum is required.');
  return async function postgresOwnerRateLimiter(req, res, next) {
    if (!pool || typeof pool.query !== 'function') return res.status(503).json({ error: 'Limiteur de sécurité OWNER indisponible.' });
    const address = typeof req.ip === 'string' && req.ip.trim() ? req.ip.trim() : typeof req.socket?.remoteAddress === 'string' ? req.socket.remoteAddress.trim() : '';
    if (!address) return res.status(503).json({ error: 'Adresse client indisponible pour le contrôle OWNER.' });
    const bucketKey = crypto.createHash('sha256').update('baye-owner-webauthn:' + address, 'utf8').digest('hex');
    try {
      await pool.query('DELETE FROM baye_owner_rate_limits WHERE expires_at <= NOW()');
      const result = await pool.query(
        'INSERT INTO baye_owner_rate_limits (bucket_key, window_started_at, hits, expires_at) ' +
        'VALUES ($1, NOW(), 1, NOW() + make_interval(secs => $2::double precision / 1000)) ' +
        'ON CONFLICT (bucket_key) DO UPDATE SET ' +
        'window_started_at = CASE WHEN baye_owner_rate_limits.window_started_at <= NOW() - make_interval(secs => $2::double precision / 1000) THEN NOW() ELSE baye_owner_rate_limits.window_started_at END, ' +
        'hits = CASE WHEN baye_owner_rate_limits.window_started_at <= NOW() - make_interval(secs => $2::double precision / 1000) THEN 1 ELSE baye_owner_rate_limits.hits + 1 END, ' +
        'expires_at = CASE WHEN baye_owner_rate_limits.window_started_at <= NOW() - make_interval(secs => $2::double precision / 1000) THEN NOW() + make_interval(secs => $2::double precision / 1000) ELSE baye_owner_rate_limits.expires_at END ' +
        'RETURNING hits, expires_at',
        [bucketKey, windowMs],
      );
      const row = result.rows?.[0];
      const hits = Number(row?.hits);
      const resetAt = row?.expires_at ? new Date(row.expires_at).getTime() : NaN;
      if (!Number.isSafeInteger(hits) || hits < 1 || !Number.isFinite(resetAt)) return res.status(503).json({ error: 'Réponse invalide du limiteur de sécurité OWNER.' });
      const retryAfter = Math.max(0, Math.ceil((resetAt - Date.now()) / 1000));
      res.setHeader('RateLimit-Limit', String(max));
      res.setHeader('RateLimit-Remaining', String(Math.max(0, max - hits)));
      res.setHeader('RateLimit-Reset', String(retryAfter));
      if (hits > max) {
        res.setHeader('Retry-After', String(Math.max(1, retryAfter)));
        return res.status(429).json({ error: 'Trop de tentatives OWNER. Attendez avant de réessayer.' });
      }
      return next();
    } catch {
      return res.status(503).json({ error: 'Contrôle des tentatives OWNER indisponible. Réessayez plus tard.' });
    }
  };
}