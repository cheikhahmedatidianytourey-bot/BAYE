import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { OWNER_SECURITY_LIMITS, createOwnerSecurityStore } from '../server/owner-security.js';

function fakePool() {
  return {
    async query() { throw new Error('database access not expected during construction'); },
    async connect() { throw new Error('database access not expected during construction'); },
  };
}

test('OWNER security configuration is HTTPS-bound and has bounded ceremony lifetimes', () => {
  assert.equal(OWNER_SECURITY_LIMITS.codeMinBytes, 8);
  assert.equal(OWNER_SECURITY_LIMITS.codeMaxBytes, 128);
  assert.equal(OWNER_SECURITY_LIMITS.sessionTtlSeconds, 900);
  assert.equal(OWNER_SECURITY_LIMITS.preAuthTtlSeconds, 300);
  assert.equal(OWNER_SECURITY_LIMITS.challengeTtlSeconds, 300);
  assert.doesNotThrow(() => createOwnerSecurityStore({
    pool: fakePool(), ownerId: 'owner-test', rpID: 'example.com', expectedOrigin: 'https://example.com',
  }));
  assert.throws(() => createOwnerSecurityStore({
    pool: fakePool(), ownerId: 'owner-test', rpID: 'example.com', expectedOrigin: 'http://example.com',
  }), /Configuration WebAuthn refusée/);
  assert.throws(() => createOwnerSecurityStore({
    pool: fakePool(), ownerId: 'owner-test', rpID: 'example.com', expectedOrigin: 'https://evil.example.net',
  }), /Configuration WebAuthn refusée/);
});

test('OWNER verifies WebAuthn with mandatory local user verification and exact relying-party identity', () => {
  const source = createOwnerSecurityStore.toString();
  assert.match(source, /userVerification: 'required'/);
  assert.match(source, /requireUserVerification: true/);
  assert.match(source, /expectedOrigin: relyingParty\.expectedOrigin/);
  assert.match(source, /expectedRPID: relyingParty\.rpID/);
  assert.match(source, /authenticationInfo\?\.userVerified !== true/);
  assert.match(source, /registrationInfo\?\.userVerified !== true/);
});

test('OWNER challenges are PostgreSQL-backed, expiring, purpose-bound and one-time', () => {
  const source = createOwnerSecurityStore.toString();
  assert.match(source, /baye_owner_challenges/);
  assert.match(source, /consumed_at IS NULL AND expires_at > NOW\(\)/);
  assert.match(source, /context_hash IS NOT DISTINCT FROM/);
  assert.match(source, /purpose = \$3/);
});

test('a full OWNER session is issued only after verified passkey authentication', () => {
  const source = createOwnerSecurityStore.toString();
  const beginLogin = source.slice(source.indexOf('async function beginLogin'), source.indexOf('async function startAuthentication'));
  const finishAuthentication = source.slice(source.indexOf('async function finishAuthentication'), source.indexOf('async function resolveSession'));
  assert.doesNotMatch(beginLogin, /makeSession\(/);
  assert.match(beginLogin, /preAuthToken/);
  assert.match(finishAuthentication, /verifyAuthenticationResponse/);
  assert.match(finishAuthentication, /makeSession\(passkey\.id\)/);
  assert.match(finishAuthentication, /counter = \$4/);
});

test('OWNER session validation locks the session and active passkey rows transactionally', () => {
  const source = createOwnerSecurityStore.toString();
  const resolveSession = source.slice(source.indexOf('async function resolveSession'), source.indexOf('async function revokeSession'));
  assert.match(resolveSession, /BEGIN/);
  assert.match(resolveSession, /FOR UPDATE OF s, p/);
  assert.match(resolveSession, /COMMIT/);
  assert.match(resolveSession, /ROLLBACK/);
});

test('OWNER code rotation rate-limits and persistently locks incorrect current-code attempts', async () => {
  const source = createOwnerSecurityStore.toString();
  const changeCode = source.slice(source.indexOf('async function changePassphrase'), source.indexOf('return Object.freeze'));
  assert.match(changeCode, /failed_attempts = failed_attempts \+ 1/);
  assert.match(changeCode, /locked_until = CASE WHEN failed_attempts \+ 1 >= 5/);
  const api = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(api, /ownerCodeChangeLimiter/);
  assert.match(api, /api\/owner\/security\/passphrase', authenticateBayeOwner, ownerCodeChangeLimiter/);
});

test('OWNER sessions are persistent and bound to a non-revoked registered passkey', () => {
  const source = createOwnerSecurityStore.toString();
  assert.match(source, /INSERT INTO baye_owner_sessions/);
  assert.match(source, /JOIN baye_owner_passkeys/);
  assert.match(source, /p\.status = \\'active\\'/);
  assert.match(source, /s\.expires_at > NOW\(\)/);
});

test('OWNER API no longer exposes phrase-only session creation', async () => {
  const api = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
  assert.match(api, /app\.post\('\/api\/owner\/login\/code'/);
  assert.match(api, /app\.post\('\/api\/owner\/login\/verify'/);
  assert.match(api, /createOwnerSecurityAuthenticator/);
  assert.doesNotMatch(api, /app\.post\('\/api\/owner\/session'/);
});

test('BAYE OWNER UI uses WebAuthn and never persists owner credentials in browser storage', async () => {
  const dashboard = await readFile(new URL('../src/OwnerDashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /startRegistration/);
  assert.match(dashboard, /startAuthentication/);
  assert.match(dashboard, /Code secret personnel/);
  assert.match(dashboard, /Changer mon code et fermer les sessions/);
  assert.doesNotMatch(dashboard, /localStorage|sessionStorage/);
});
