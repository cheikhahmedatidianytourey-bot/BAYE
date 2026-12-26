import test from 'node:test';
import assert from 'node:assert/strict';
import { createOwnerAuthenticator, requireBayePermission } from '../server/owner-middleware.js';
import { createVerifiedOwnerPrincipal, OWNER_PERMISSIONS } from '../server/owner-access.js';

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('legacy OWNER middleware always fails closed; phrase alone cannot authenticate', () => {
  const res = responseRecorder();
  let advanced = false;
  createOwnerAuthenticator({ sessionManager: { configured: true, verifyPhrase: async () => true } })(
    { get: () => 'Bearer ' + 'a'.repeat(43) }, res, () => { advanced = true; },
  );
  assert.equal(res.statusCode, 503);
  assert.equal(advanced, false);
});

test('permission middleware accepts only a trusted server-created OWNER principal', () => {
  const req = { bayePrincipal: createVerifiedOwnerPrincipal('owner-test') };
  const allowed = responseRecorder();
  let advanced = false;
  requireBayePermission('security:manage')(req, allowed, () => { advanced = true; });
  assert.equal(advanced, true);
  assert.deepEqual(req.bayePrincipal.permissions, OWNER_PERMISSIONS);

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
