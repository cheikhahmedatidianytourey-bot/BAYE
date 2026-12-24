import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCOUNT_SESSION_KEY, getAccountAuthorizationHeaders } from '../src/account-session.js';

test('Motion account requests attach the active Profile session token', () => {
  const storage = { getItem: (key) => key === ACCOUNT_SESSION_KEY ? 'session-token-example' : null };
  assert.deepEqual(getAccountAuthorizationHeaders(storage), {
    Authorization: 'Bearer session-token-example',
  });
});

test('anonymous Motion requests do not invent or attach a token', () => {
  assert.deepEqual(getAccountAuthorizationHeaders({ getItem: () => null }), {});
  assert.deepEqual(getAccountAuthorizationHeaders({ getItem: () => '' }), {});
  assert.deepEqual(getAccountAuthorizationHeaders(null), {});
});
