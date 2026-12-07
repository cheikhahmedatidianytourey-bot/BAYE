import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createOwnerAdminStore, createOwnerAdminAuthenticator } from '../server/owner-admin-store.js';
import { hasBayePermission } from '../server/owner-access.js';

function fakePool() {
  const admins = [];
  const audit = [];
  const pool = {
    async connect() {
      return {
        async query(sql, params = []) {
          if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return { rows: [] };
          if (sql.includes('INSERT INTO baye_owner_admins')) {
            const row = {
              id: '11111111-1111-4111-8111-111111111111',
              display_name: params[0], email: params[1], credential_hash: params[2],
              permissions: params[3], status: 'active', created_at: new Date(),
            };
            admins.push(row);
            return { rows: [row] };
          }
          if (sql.includes('INSERT INTO baye_owner_audit')) {
            audit.push(params);
            return { rows: [] };
          }
          if (sql.includes('SELECT id, display_name, email, permissions, status FROM baye_owner_admins')) {
            return { rows: admins.filter((row) => row.id === params[0]) };
          }
          if (sql.includes("SET status = 'revoked'")) {
            const row = admins.find((item) => item.id === params[0]);
            if (row) row.status = 'revoked';
            return { rows: row ? [row] : [] };
          }
          throw new Error('Unexpected fake SQL: ' + sql);
        },
        release() {},
      };
    },
    async query(sql, params = []) {
      if (sql.includes('SET last_used_at')) {
        const row = admins.find((item) => item.credential_hash === params[0] && item.status === 'active');
        if (row) return { rows: [{ id: row.id, permissions: row.permissions, status: row.status }] };
        return { rows: [] };
      }
      if (sql.includes('SELECT id, display_name, email, permissions, status, created_at')) {
        return { rows: admins };
      }
      throw new Error('Unexpected pool SQL: ' + sql);
    },
    admins, audit,
  };
  return pool;
}

test('admin creation issues a one-time random credential and writes audit atomically', async () => {
  const pool = fakePool();
  const store = createOwnerAdminStore({ pool });
  const result = await store.createAdmin({
    input: { displayName: 'Support', email: 'SUPPORT@example.com', permissions: ['users:read', 'audit:read'] },
    actor: { id: 'owner-primary', role: 'owner' },
  });
  assert.equal(result.admin.email, 'support@example.com');
  assert.equal(result.credential.length, 64);
  assert.equal(pool.admins[0].credential_hash, crypto.createHash('sha256').update(result.credential).digest('hex'));
  assert.equal(pool.audit.length, 1);
  assert.equal(Object.hasOwn(result.admin, 'credential_hash'), false);
});

test('admin permission allowlist rejects owner-only privileges and forged actors', async () => {
  const store = createOwnerAdminStore({ pool: fakePool() });
  await assert.rejects(() => store.createAdmin({
    input: { displayName: 'Bad', email: 'bad@example.com', permissions: ['security:manage'] },
    actor: { id: 'owner-primary', role: 'owner' },
  }), /Permissions administrateur non autorisées/);
  await assert.rejects(() => store.createAdmin({
    input: { displayName: 'Bad', email: 'bad@example.com', permissions: [] },
    actor: { id: 'fake', role: 'admin' },
  }), /OWNER_REQUIRED/);
});

test('admin authentication checks active status and produces a permission-limited principal', async () => {
  const pool = fakePool();
  const store = createOwnerAdminStore({ pool });
  const created = await store.createAdmin({
    input: { displayName: 'Read only', email: 'reader@example.com', permissions: ['users:read'] },
    actor: { id: 'owner-primary', role: 'owner' },
  });
  const principal = await store.authenticateToken(created.credential);
  assert.equal(principal.role, 'admin');
  assert.equal(hasBayePermission(principal, 'users:read'), true);
  assert.equal(hasBayePermission(principal, 'users:support'), false);
  assert.equal(hasBayePermission(principal, 'admins:manage'), false);
  assert.equal(await store.authenticateToken('wrong'), null);
});

test('revocation is audited and immediately disables subsequent authentication', async () => {
  const pool = fakePool();
  const store = createOwnerAdminStore({ pool });
  const created = await store.createAdmin({
    input: { displayName: 'Temporary', email: 'temp@example.com', permissions: ['audit:read'] },
    actor: { id: 'owner-primary', role: 'owner' },
  });
  const revoked = await store.revokeAdmin({
    adminId: created.admin.id, actor: { id: 'owner-primary', role: 'owner' }, reason: 'Fin de mission',
  });
  assert.equal(revoked.status, 'revoked');
  assert.equal(pool.audit.length, 2);
  assert.equal(await store.authenticateToken(created.credential), null);
});

test('admin authenticator rejects missing bearer credentials', async () => {
  const store = createOwnerAdminStore({ pool: fakePool() });
  const middleware = createOwnerAdminAuthenticator({ store });
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let advanced = false;
  await middleware({ get: () => undefined }, res, () => { advanced = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(advanced, false);
});
