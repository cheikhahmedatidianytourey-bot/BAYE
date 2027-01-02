import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createOwnerAuthenticator, requireBayePermission } from '../server/owner-middleware.js';

const token = 'baye-owner-middleware-test-secret-with-32-chars';
const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('owner authentication fails closed when credential fingerprint is missing', () => {
  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({})( { get: () => 'Bearer ' + token }, res, () => { advanced = true; });
  assert.equal(res.statusCode, 503);
  assert.equal(advanced, false);
});

test('owner authentication rejects invalid bearer credentials', () => {
  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ ownerTokenHash: tokenHash, ownerId: 'owner-test' })(
    { get: () => 'Bearer incorrect-secret-with-at-least-32-characters' },
    res,
    () => { advanced = true; },
  );
  assert.equal(res.statusCode, 401);
  assert.equal(advanced, false);
});

test('owner authentication attaches the server-verified owner principal', () => {
  const req = { get: () => 'Bearer ' + token };
  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ ownerTokenHash: tokenHash, ownerId: 'owner-1' })(req, res, () => { advanced = true; });
  assert.equal(advanced, true);
  assert.equal(req.bayePrincipal.id, 'owner-1');
  assert.equal(req.bayePrincipal.role, 'owner');
});

test('permission middleware allows only permissions held by the verified principal', () => {
  const req = { get: (name) => name === 'authorization' ? 'Bearer ' + token : undefined };
  const authRes = responseRecorder();
  createOwnerAuthenticator({ ownerTokenHash: tokenHash, ownerId: 'owner-verified' })(req, authRes, () => {});
  const allowed = responseRecorder();
  let advanced = false;
  requireBayePermission('security:manage')(req, allowed, () => { advanced = true; });
  assert.equal(advanced, true);

  const denied = responseRecorder();
  requireBayePermission('unknown:manage')(req, denied, () => { throw new Error('must not advance'); });
  assert.equal(denied.statusCode, 403);
});

test('forged principals cannot pass owner-only permission checks without authentication', () => {
  for (const principal of [
    { role: 'user', permissions: ['security:manage'] },
    { role: 'admin', permissions: ['billing:manage'] },
  ]) {
    const res = responseRecorder();
    let advanced = false;
    requireBayePermission('security:manage')({ bayePrincipal: principal }, res, () => { advanced = true; });
    assert.equal(advanced, false);
    assert.equal(res.statusCode, 403);
  }
});


test('owner authentication fails closed when owner identity is missing or malformed', () => {
  for (const ownerId of [undefined, '', 'invalid\\nidentity']) {
    const res = responseRecorder();
    let advanced = false;
    createOwnerAuthenticator({ ownerTokenHash: tokenHash, ownerId })(
      { get: () => 'Bearer ' + token }, res, () => { advanced = true; },
    );
    assert.equal(res.statusCode, 503);
    assert.equal(advanced, false);
  }
});
