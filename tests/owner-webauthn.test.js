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
      return { rows: [{ id: 'session-row-1' }] };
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


test('OWNER WebAuthn challenges are consumed once and cannot be replayed', async () => {
  let consumed = false;
  const client = {
    async query(sql) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (/SELECT id FROM baye_owner_webauthn_challenges/.test(sql)) {
        return { rows: consumed ? [] : [{ id: 'challenge-row-1' }] };
      }
      if (/UPDATE baye_owner_webauthn_challenges SET consumed_at/.test(sql)) {
        consumed = true;
        return { rows: [] };
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    release() {},
  };
  const store = createOwnerWebAuthnStore({
    ownerId: 'owner-test',
    pool: { query: async () => ({ rows: [] }), connect: async () => client },
  });
  assert.equal(await store.consumeChallenge('authentication', 'a-valid-challenge-value-123'), true);
  assert.equal(consumed, true);
  assert.equal(await store.consumeChallenge('authentication', 'a-valid-challenge-value-123'), false);
});

test('OWNER initial passkey enrollment authorization is consumed only once', async () => {
  let consumed = false;
  const pool = {
    async query(sql, params) {
      assert.match(sql, /INSERT INTO baye_owner_enrollment_authorizations/);
      assert.equal(params[0], 'owner-test');
      if (consumed) return { rows: [] };
      consumed = true;
      return { rows: [{ owner_id: 'owner-test' }] };
    },
    async connect() { throw new Error('unexpected connection'); },
  };
  const store = createOwnerWebAuthnStore({ pool, ownerId: 'owner-test' });
  assert.equal(await store.consumeEnrollmentAuthorization(), true);
  assert.equal(await store.consumeEnrollmentAuthorization(), false);
});

test('OWNER authenticator counters use compare-and-swap and reject stale concurrent assertions', async () => {
  let currentCounter = 4;
  const store = createOwnerWebAuthnStore({
    ownerId: 'owner-test',
    pool: {
      async query(sql, params) {
        assert.match(sql, /AND counter = \$3/);
        if (currentCounter !== params[2]) return { rows: [] };
        currentCounter = params[3];
        return { rows: [{ id: 'credential-row-1' }] };
      },
      async connect() { throw new Error('unexpected connection'); },
    },
  });
  assert.equal(await store.updateCredentialCounter('credential-id-123', 4, 5), true);
  assert.equal(await store.updateCredentialCounter('credential-id-123', 4, 5), false);
  assert.equal(currentCounter, 5);
});


test('OWNER initial enrollment rejects malformed challenges before opening a transaction', async () => {
  let connected = false;
  const store = createOwnerWebAuthnStore({
    ownerId: 'owner-test',
    pool: {
      query: async () => ({ rows: [] }),
      connect: async () => {
        connected = true;
        throw new Error('unexpected connection');
      },
    },
  });

  await assert.rejects(
    store.consumeEnrollmentAuthorizationAndSaveChallenge('short'),
    /Invalid WebAuthn challenge/,
  );
  assert.equal(connected, false);
});

test('OWNER initial enrollment rolls back authorization when registration challenge insertion fails', async () => {
  const statements = [];
  let released = false;
  const failure = new Error('simulated challenge insertion failure');

  const client = {
    async query(sql, params) {
      statements.push(sql);

      if (sql === 'BEGIN' || sql === 'ROLLBACK') {
        return { rows: [] };
      }

      if (sql === 'COMMIT') {
        throw new Error('COMMIT must not be reached');
      }

      if (/INSERT INTO baye_owner_enrollment_authorizations/.test(sql)) {
        assert.equal(params[0], 'owner-test');
        return { rows: [{ owner_id: 'owner-test' }] };
      }

      if (/SELECT id FROM baye_owner_passkeys/.test(sql)) {
        return { rows: [] };
      }

      if (/DELETE FROM baye_owner_webauthn_challenges/.test(sql)) {
        return { rows: [] };
      }

      if (/INSERT INTO baye_owner_webauthn_challenges/.test(sql)) {
        assert.equal(params[1], 'valid-registration-challenge-123');
        throw failure;
      }

      throw new Error('Unexpected SQL: ' + sql);
    },
    release() {
      released = true;
    },
  };

  const store = createOwnerWebAuthnStore({
    ownerId: 'owner-test',
    pool: {
      query: async () => ({ rows: [] }),
      connect: async () => client,
    },
  });

  await assert.rejects(
    store.consumeEnrollmentAuthorizationAndSaveChallenge(
      'valid-registration-challenge-123',
    ),
    error => error === failure,
  );

  assert.equal(statements[0], 'BEGIN');
  assert.ok(statements.includes('ROLLBACK'));
  assert.equal(statements.includes('COMMIT'), false);
  assert.equal(released, true);
});
