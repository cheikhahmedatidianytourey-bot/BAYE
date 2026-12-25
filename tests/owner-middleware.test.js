import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createOwnerSessionManager } from '../server/owner-session.js';
import { createOwnerAuthenticator, requireBayePermission } from '../server/owner-middleware.js';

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

test('OWNER middleware fails closed when passphrase verifier is missing', () => {
  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ sessionManager: createOwnerSessionManager({}) })(
    { get: () => 'Bearer ' + 'a'.repeat(43) }, res, () => { advanced = true; },
  );
  assert.equal(res.statusCode, 503);
  assert.equal(advanced, false);
});

test('OWNER middleware rejects malformed and unknown sessions', () => {
  const manager = createOwnerSessionManager({ credentialHash });
  for (const authorization of ['Basic abc', 'Bearer short', 'Bearer ' + 'b'.repeat(43)]) {
    const res = responseRecorder();
    let advanced = false;
    createOwnerAuthenticator({ sessionManager: manager })(
      { get: () => authorization }, res, () => { advanced = true; },
    );
    assert.equal(res.statusCode, 401);
    assert.equal(advanced, false);
  }
});

test('verified passphrase creates a session accepted by OWNER middleware', async () => {
  const manager = createOwnerSessionManager({ credentialHash, ownerId: 'owner-1' });
  const session = await manager.createSession(phrase);
  assert.ok(session.sessionToken);
  assert.equal(session.expiresInSeconds, 900);
  const req = { get: () => 'Bearer ' + session.sessionToken };
  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ sessionManager: manager })(req, res, () => { advanced = true; });
  assert.equal(advanced, true);
  assert.equal(req.bayePrincipal.id, 'owner-1');
  assert.equal(req.bayePrincipal.role, 'owner');
});

test('incorrect and too-short passphrases do not create sessions', async () => {
  const manager = createOwnerSessionManager({ credentialHash });
  assert.equal(await manager.createSession('incorrect phrase with enough length'), null);
  assert.equal(await manager.createSession('short'), null);
});

test('permission middleware allows verified owner and rejects forged principals', async () => {
  const manager = createOwnerSessionManager({ credentialHash });
  const session = await manager.createSession(phrase);
  const req = { get: () => 'Bearer ' + session.sessionToken };
  createOwnerAuthenticator({ sessionManager: manager })(req, responseRecorder(), () => {});
  const allowed = responseRecorder();
  let advanced = false;
  requireBayePermission('security:manage')(req, allowed, () => { advanced = true; });
  assert.equal(advanced, true);

  for (const principal of [
    { role: 'user', permissions: ['security:manage'] },
    { role: 'owner', permissions: ['security:manage'] },
  ]) {
    const denied = responseRecorder();
    let forgedAdvanced = false;
    requireBayePermission('security:manage')({ bayePrincipal: principal }, denied, () => { forgedAdvanced = true; });
    assert.equal(forgedAdvanced, false);
    assert.equal(denied.statusCode, 403);
  }
});
