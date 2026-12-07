import crypto from 'node:crypto';
import { ADMIN_ASSIGNABLE_PERMISSIONS, createVerifiedAdminPrincipal } from './owner-access.js';

const ALLOWED = new Set(ADMIN_ASSIGNABLE_PERMISSIONS);

function normalizeAdminInput({ displayName, email, permissions } = {}) {
  if (typeof displayName !== 'string' || displayName.trim().length < 1 || displayName.trim().length > 120) {
    throw new TypeError('Nom administrateur invalide.');
  }
  if (typeof email !== 'string' || email.trim().length > 254
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    throw new TypeError('Adresse e-mail administrateur invalide.');
  }
  if (!Array.isArray(permissions) || permissions.length < 1 || permissions.length > ALLOWED.size
      || permissions.some((permission) => typeof permission !== 'string' || !ALLOWED.has(permission))) {
    throw new TypeError('Permissions administrateur non autorisées.');
  }
  return {
    displayName: displayName.trim(),
    email: email.trim().toLowerCase(),
    permissions: [...new Set(permissions)],
  };
}

function adminAuditSnapshot(row) {
  return {
    id: row.id,
    displayName: row.display_name,
    email: row.email,
    permissions: row.permissions,
    status: row.status,
  };
}

export function createOwnerAdminStore({ pool } = {}) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function') {
    throw new TypeError('A PostgreSQL pool is required.');
  }

  async function createAdmin({ input, actor }) {
    if (actor?.role !== 'owner' || typeof actor.id !== 'string') throw new Error('OWNER_REQUIRED');
    const clean = normalizeAdminInput(input);
    const token = crypto.randomBytes(32).toString('hex');
    const credentialHash = crypto.createHash('sha256').update(token).digest('hex');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO baye_owner_admins
          (display_name, email, credential_hash, permissions, created_by_owner_id)
         VALUES ($1, $2, $3, $4::text[], $5)
         RETURNING id, display_name, email, permissions, status, created_at`,
        [clean.displayName, clean.email, credentialHash, clean.permissions, actor.id],
      );
      const row = inserted.rows[0];
      await client.query(
        `INSERT INTO baye_owner_audit
          (actor_id, actor_role, action, target_type, target_id, after_data)
         VALUES ($1, 'owner', 'owner.admin.created', 'admin', $2, $3::jsonb)`,
        [actor.id, row.id, JSON.stringify(adminAuditSnapshot(row))],
      );
      await client.query('COMMIT');
      return { admin: adminAuditSnapshot(row), credential: token };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (error?.code === '23505') throw new Error('ADMIN_ALREADY_EXISTS');
      throw error;
    } finally {
      client.release();
    }
  }

  async function authenticateToken(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return null;
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    const result = await pool.query(
      `UPDATE baye_owner_admins
          SET last_used_at = NOW()
        WHERE credential_hash = $1 AND status = 'active'
        RETURNING id, permissions, status`,
      [hash],
    );
    return result.rows[0] ? createVerifiedAdminPrincipal(result.rows[0]) : null;
  }

  async function listAdmins() {
    const result = await pool.query(
      `SELECT id, display_name, email, permissions, status, created_at,
              updated_at, last_used_at, revoked_at
         FROM baye_owner_admins
        ORDER BY created_at DESC LIMIT 200`,
    );
    return result.rows.map((row) => ({
      id: row.id,
      displayName: row.display_name,
      email: row.email,
      permissions: row.permissions,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastUsedAt: row.last_used_at,
      revokedAt: row.revoked_at,
    }));
  }

  async function revokeAdmin({ adminId, actor, reason = null } = {}) {
    if (actor?.role !== 'owner' || typeof actor.id !== 'string') throw new Error('OWNER_REQUIRED');
    if (typeof adminId !== 'string' || !/^[0-9a-f-]{36}$/i.test(adminId)) {
      throw new TypeError('Identifiant administrateur invalide.');
    }
    if (reason !== null && (typeof reason !== 'string' || reason.length > 1000)) {
      throw new TypeError('Motif de révocation invalide.');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const selected = await client.query(
        'SELECT id, display_name, email, permissions, status FROM baye_owner_admins WHERE id = $1 FOR UPDATE',
        [adminId],
      );
      const current = selected.rows[0];
      if (!current) {
        await client.query('ROLLBACK');
        return null;
      }
      if (current.status === 'revoked') {
        await client.query('COMMIT');
        return { id: current.id, status: 'revoked', alreadyRevoked: true };
      }
      const updated = await client.query(
        `UPDATE baye_owner_admins
            SET status = 'revoked', revoked_at = NOW(), updated_at = NOW()
          WHERE id = $1
          RETURNING id, display_name, email, permissions, status`,
        [adminId],
      );
      await client.query(
        `INSERT INTO baye_owner_audit
          (actor_id, actor_role, action, target_type, target_id, before_data, after_data, reason)
         VALUES ($1, 'owner', 'owner.admin.revoked', 'admin', $2, $3::jsonb, $4::jsonb, $5)`,
        [actor.id, adminId, JSON.stringify(adminAuditSnapshot(current)),
          JSON.stringify(adminAuditSnapshot(updated.rows[0])), reason],
      );
      await client.query('COMMIT');
      return { id: updated.rows[0].id, status: updated.rows[0].status, alreadyRevoked: false };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }


  async function listAudit({ page = 1, pageSize = 25, actorId = null, action = null, targetType = null } = {}) {
    const safePage = Number.isInteger(page) && page >= 1 && page <= 100000 ? page : 1;
    const safePageSize = Number.isInteger(pageSize) && pageSize >= 1 && pageSize <= 100 ? pageSize : 25;
    for (const [value, max, label] of [[actorId, 200, 'actorId'], [action, 120, 'action'], [targetType, 80, 'targetType']]) {
      if (value !== null && (typeof value !== 'string' || value.length < 1 || value.length > max)) {
        throw new TypeError('Filtre audit invalide: ' + label);
      }
    }
    const clauses = [];
    const params = [];
    for (const [column, value] of [['actor_id', actorId], ['action', action], ['target_type', targetType]]) {
      if (value !== null) { params.push(value); clauses.push(column + ' = 
}

export function createOwnerAdminAuthenticator({ store } = {}) {
  if (!store || typeof store.authenticateToken !== 'function') throw new TypeError('Admin store is required.');
  return async function authenticateBayeAdmin(req, res, next) {
    const authorization = typeof req.get === 'function'
      ? req.get('authorization')
      : req.headers?.authorization;
    const match = typeof authorization === 'string' ? /^Bearer ([^\s]+)$/.exec(authorization) : null;
    if (!match) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const principal = await store.authenticateToken(match[1]);
      if (!principal) return res.status(401).json({ error: 'Unauthorized' });
      req.bayePrincipal = principal;
      return next();
    } catch {
      return res.status(503).json({ error: 'Admin authentication is temporarily unavailable.' });
    }
  };
}
 + params.length); }
    }
    const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
    const count = await pool.query('SELECT COUNT(*)::int AS total FROM baye_owner_audit' + where, params);
    const total = Number(count.rows[0]?.total || 0);
    const offset = (safePage - 1) * safePageSize;
    const queryParams = [...params, safePageSize, offset];
    const rows = await pool.query(
      `SELECT id, actor_id, actor_role, action, target_type, target_id, request_id, created_at
         FROM baye_owner_audit${where}
        ORDER BY created_at DESC, id DESC
        LIMIT ${params.length + 1} OFFSET ${params.length + 2}`,
      queryParams,
    );
    return {
      items: rows.rows.map((row) => ({
        id: row.id, actorId: row.actor_id, actorRole: row.actor_role,
        action: row.action, targetType: row.target_type, targetId: row.target_id,
        requestId: row.request_id, createdAt: row.created_at,
      })),
      page: safePage, pageSize: safePageSize, total,
    };
  }

  return Object.freeze({ createAdmin, authenticateToken, listAdmins, revokeAdmin, listAudit });
}

export function createOwnerAdminAuthenticator({ store } = {}) {
  if (!store || typeof store.authenticateToken !== 'function') throw new TypeError('Admin store is required.');
  return async function authenticateBayeAdmin(req, res, next) {
    const authorization = typeof req.get === 'function'
      ? req.get('authorization')
      : req.headers?.authorization;
    const match = typeof authorization === 'string' ? /^Bearer ([^\s]+)$/.exec(authorization) : null;
    if (!match) return res.status(401).json({ error: 'Unauthorized' });
    try {
      const principal = await store.authenticateToken(match[1]);
      if (!principal) return res.status(401).json({ error: 'Unauthorized' });
      req.bayePrincipal = principal;
      return next();
    } catch {
      return res.status(503).json({ error: 'Admin authentication is temporarily unavailable.' });
    }
  };
}
