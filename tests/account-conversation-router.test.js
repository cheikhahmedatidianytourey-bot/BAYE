import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createAccountConversationRouter } from '../server/account-conversation-router.js';

const ACCOUNT_A = '11111111-1111-4111-8111-111111111111';
const ACCOUNT_B = '22222222-2222-4222-8222-222222222222';

async function withServer(t, store) {
  const app = express();
  app.use(express.json());
  app.use('/api/conversations', createAccountConversationRouter({
    store,
    authenticateAccount(req, res, next) {
      const token = req.get('authorization');
      if (token === 'Bearer account-a') req.bayeAccount = { id: ACCOUNT_A };
      else if (token === 'Bearer account-b') req.bayeAccount = { id: ACCOUNT_B };
      else return res.status(401).json({ error: 'Connexion requise.' });
      return next();
    },
  }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port + '/api/conversations';
}

test('conversation router rejects requests without an authenticated account', async t => {
  const base = await withServer(t, {
    list: async () => [],
    create: async () => ({}),
    get: async () => null,
    append: async () => null,
    remove: async () => false,
  });
  const response = await fetch(base);
  assert.equal(response.status, 401);
});

test('conversation router derives account ownership only from authenticated middleware', async t => {
  const calls = [];
  const base = await withServer(t, {
    list: async accountId => { calls.push(['list', accountId]); return []; },
    create: async (accountId, input) => { calls.push(['create', accountId, input.module]); return { id: 'c1' }; },
    get: async (accountId, id) => { calls.push(['get', accountId, id]); return null; },
    append: async (accountId, id, messages) => { calls.push(['append', accountId, id, messages.length]); return null; },
    remove: async (accountId, id) => { calls.push(['remove', accountId, id]); return false; },
  });
  const headers = { Authorization: 'Bearer account-a', 'Content-Type': 'application/json' };
  assert.equal((await fetch(base, { headers })).status, 200);
  const created = await fetch(base, { method: 'POST', headers, body: JSON.stringify({ module: 'global', accountId: ACCOUNT_B }) });
  assert.equal(created.status, 201);
  assert.equal((await fetch(base + '/not-a-real-id', { headers })).status, 404);
  assert.deepEqual(calls, [['list', ACCOUNT_A], ['create', ACCOUNT_A, 'global'], ['get', ACCOUNT_A, 'not-a-real-id']]);
});

test('conversation router returns unavailable instead of silently accepting writes without storage', async t => {
  const base = await withServer(t, null);
  const response = await fetch(base, {
    method: 'POST',
    headers: { Authorization: 'Bearer account-a', 'Content-Type': 'application/json' },
    body: JSON.stringify({ module: 'global' }),
  });
  assert.equal(response.status, 503);
});


test('conversation router validates pagination and passes the cursor to the account-scoped store', async t => {
  const calls = [];
  const base = await withServer(t, {
    list: async () => [],
    create: async () => ({ id: 'c1' }),
    get: async (accountId, id, page) => { calls.push({ accountId, id, page }); return { id, messages: [], hasMore: false }; },
    append: async () => null,
    remove: async () => false,
  });
  const headers = { Authorization: 'Bearer account-a' };
  assert.equal((await fetch(base + '/conversation-1?limit=12&before=44', { headers })).status, 200);
  assert.deepEqual(calls, [{ accountId: ACCOUNT_A, id: 'conversation-1', page: { limit: 12, before: 44 } }]);
  assert.equal((await fetch(base + '/conversation-1?limit=0', { headers })).status, 400);
  assert.equal((await fetch(base + '/conversation-1?before=-1', { headers })).status, 400);
});
