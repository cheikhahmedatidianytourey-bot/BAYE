import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createOwnerSessionManager } from '../server/owner-session.js';
import { createOwnerAuthenticator } from '../server/owner-middleware.js';

const phrase = 'a sufficiently long private owner passphrase for tests';
const salt = crypto.randomBytes(16);
const digest = crypto.scryptSync(phrase, salt, 64, { N: 16384, r: 8, p: 1 });
const credentialHash = `scrypt$16384$8$1$${salt.toString('hex')}$${digest.toString('hex')}`;

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('legacy phrase verification authorizes migration without issuing a session', async () => {
  const manager = createOwnerSessionManager({ credentialHash });
  assert.equal(await manager.verifyPhrase(phrase), true);
  assert.equal(manager.resolveSession('Bearer ' + 'a'.repeat(43)), null);
  assert.equal(await manager.verifyPhrase('incorrect phrase with enough length'), false);
});

test('OWNER sessions expire exactly at the 15-minute boundary', async () => {
  let now = 1_000_000;
  const manager = createOwnerSessionManager({ credentialHash, clock: () => now });
  const session = await manager.createSession(phrase);
  const authorization = 'Bearer ' + session.sessionToken;

  assert.equal(session.expiresInSeconds, 900);
  assert.equal(session.expiresAt, now + 900_000);
  assert.equal(manager.resolveSession(authorization)?.role, 'owner');

  now = session.expiresAt - 1;
  assert.equal(manager.resolveSession(authorization)?.role, 'owner');

  now = session.expiresAt;
  assert.equal(manager.resolveSession(authorization), null);

  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ sessionManager: manager })(
    { get: () => authorization }, res, () => { advanced = true; },
  );
  assert.equal(res.statusCode, 401);
  assert.equal(advanced, false);
});

test('OWNER session revocation immediately invalidates only the selected session', async () => {
  const manager = createOwnerSessionManager({ credentialHash });
  const first = await manager.createSession(phrase);
  const second = await manager.createSession(phrase);
  const firstAuthorization = 'Bearer ' + first.sessionToken;
  const secondAuthorization = 'Bearer ' + second.sessionToken;

  assert.equal(manager.revokeSession('Bearer malformed'), false);
  assert.equal(manager.revokeSession('Bearer ' + 'z'.repeat(43)), false);
  assert.equal(manager.revokeSession(firstAuthorization), true);
  assert.equal(manager.revokeSession(firstAuthorization), false);
  assert.equal(manager.resolveSession(firstAuthorization), null);
  assert.equal(manager.resolveSession(secondAuthorization)?.role, 'owner');

  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ sessionManager: manager })(
    { get: () => firstAuthorization }, res, () => { advanced = true; },
  );
  assert.equal(res.statusCode, 401);
  assert.equal(advanced, false);
});
