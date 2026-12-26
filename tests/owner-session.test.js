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

test('legacy OWNER phrase may verify migration proof but cannot create any session', async () => {
  const manager = createOwnerSessionManager({ credentialHash });
  assert.equal(manager.configured, true);
  assert.equal(await manager.verifyPhrase(phrase), true);
  assert.equal(await manager.verifyPhrase('incorrect phrase with enough length'), false);
  assert.equal(await manager.verifyPhrase('short'), false);
  assert.equal('createSession' in manager, false);
  assert.equal('resolveSession' in manager, false);
  assert.equal('revokeSession' in manager, false);
});

test('legacy OWNER authenticator rejects even a correctly configured phrase verifier', async () => {
  const manager = createOwnerSessionManager({ credentialHash });
  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ sessionManager: manager })(
    { get: () => 'Bearer ' + 'a'.repeat(43) }, res, () => { advanced = true; },
  );
  assert.equal(res.statusCode, 503);
  assert.equal(advanced, false);
  assert.equal(await manager.verifyPhrase(phrase), true);
});

test('missing or malformed legacy phrase verifier fails closed', async () => {
  const missing = createOwnerSessionManager({});
  assert.equal(missing.configured, false);
  assert.equal(await missing.verifyPhrase(phrase), false);
  const malformed = createOwnerSessionManager({ credentialHash: 'scrypt$1$2$3$bad$bad' });
  assert.equal(malformed.configured, false);
  assert.equal(await malformed.verifyPhrase(phrase), false);
});
