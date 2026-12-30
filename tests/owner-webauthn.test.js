import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createOwnerWebAuthnStore, createOwnerSessionAuthenticator } from '../server/owner-webauthn-store.js';

const sessionToken = 'owner-session-token-for-webauthn-test-1234567890';
const sessionHash = crypto.createHash('sha256').update(sessionToken).digest('hex');

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('OWNER WebAuthn session store returns a verified owner principal only for an active stored session', async () => {
  const pool = {
    query: async (sql, params) => {
      assert.match(sql, /UPDATE baye_owner_sessions/);
      assert.equal(params[0], 'owner-test');
      assert.equal(params[1], sessionHash);
      return { rows: [{ token_hash: sessionHash }] };
    },
    connect: async () => { throw new Error('unexpected connection'); },
  };
  const store = createOwnerWebAuthnStore({ pool, ownerId: 'owner-test' });
  const principal = await store.authenticateSession(sessionToken);
  assert.equal(principal?.id, 'owner-test');
  assert.equal(principal?.role, 'owner');
});

test('OWNER WebAuthn session store rejects malformed tokens without querying PostgreSQL', async () => {
  let queried = false;
  const pool = {
    query: async () => { queried = true; return { rows: [] }; },
    connect: async () => { throw new Error('unexpected connection'); },
  };
  const store = createOwnerWebAuthnStore({ pool, ownerId: 'owner-test' });
  assert.equal(await store.authenticateSession('too-short'), null);
  assert.equal(queried, false);
});

test('OWNER session middleware rejects the raw owner secret and missing bearer tokens', async () => {
  const store = { authenticateSession: async () => null };
  const middleware = createOwnerSessionAuthenticator({ store });
  for (const authorization of [
    'Bearer baye-owner-raw-secret-which-is-not-a-session',
    undefined,
  ]) {
    const req = { get: () => authorization };
    const res = responseRecorder();
    let advanced = false;
    await middleware(req, res, () => { advanced = true; });
    assert.equal(res.statusCode, 401);
    assert.equal(advanced, false);
  }
});

test('OWNER session middleware attaches only the store-verified principal', async () => {
  const principal = Object.freeze({ id: 'owner-test', role: 'owner' });
  let seenToken = '';
  const middleware = createOwnerSessionAuthenticator({
    store: { authenticateSession: async token => { seenToken = token; return principal; } },
  });
  const req = { get: () => 'Bearer ' + sessionToken };
  const res = responseRecorder();
  let advanced = false;
  await middleware(req, res, () => { advanced = true; });
  assert.equal(advanced, true);
  assert.equal(seenToken, sessionToken);
  assert.equal(req.bayePrincipal, principal);
  assert.equal(req.bayeOwnerSessionToken, sessionToken);
});
