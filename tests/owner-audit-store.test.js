import test from 'node:test';
import assert from 'node:assert/strict';
import { createOwnerAdminStore } from '../server/owner-admin-store.js';

test('audit reader uses parameterized filters and bounded pagination without exposing JSON snapshots', async () => {
  const calls = [];
  const pool = {
    async connect() { throw new Error('not used'); },
    async query(sql, params = []) {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT COUNT(*)')) return { rows: [{ total: 3 }] };
      return { rows: [{
        id: '17', actor_id: 'owner-1', actor_role: 'owner', action: 'owner.admin.created',
        target_type: 'admin', target_id: 'admin-2', request_id: 'req-1', created_at: new Date('2026-12-07T12:00:00Z'),
        before_data: { credential: 'must-not-appear' }, after_data: { token: 'must-not-appear' },
      }] };
    },
  };
  const store = createOwnerAdminStore({ pool });
  const result = await store.listAudit({ page: 2, pageSize: 1, actorId: 'owner-1', action: 'owner.admin.created' });
  assert.equal(result.total, 3);
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 1);
  assert.equal(result.items[0].actorId, 'owner-1');
  assert.equal(Object.hasOwn(result.items[0], 'before_data'), false);
  assert.equal(JSON.stringify(result).includes('must-not-appear'), false);
  assert.deepEqual(calls[0].params, ['owner-1', 'owner.admin.created']);
  assert.deepEqual(calls[1].params, ['owner-1', 'owner.admin.created', 1, 1]);
  assert.doesNotMatch(calls[1].sql, /before_data|after_data|credential_hash/i);
});

test('audit reader rejects malformed filters and clamps page size to its supported range', async () => {
  const pool = {
    async connect() { throw new Error('not used'); },
    async query(sql) {
      if (sql.startsWith('SELECT COUNT(*)')) return { rows: [{ total: 0 }] };
      return { rows: [] };
    },
  };
  const store = createOwnerAdminStore({ pool });
  await assert.rejects(() => store.listAudit({ actorId: '' }), /Filtre audit invalide/);
  const result = await store.listAudit({ page: -1, pageSize: 101 });
  assert.equal(result.page, 1);
  assert.equal(result.pageSize, 25);
});
