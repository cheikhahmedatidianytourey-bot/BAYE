import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { createOwnerSecurityStore } from '../server/owner-security.js';

function hasExplicitIsolatedTestDatabase() {
  if (process.env.BAYE_OWNER_INTEGRATION_TESTS !== 'true' || !process.env.DATABASE_URL) return false;
  try {
    const url = new URL(process.env.DATABASE_URL);
    return url.protocol === 'postgresql:'
      && ['localhost', '127.0.0.1', '::1'].includes(url.hostname)
      && decodeURIComponent(url.username) === 'baye_test'
      && url.pathname === '/baye_test';
  } catch {
    return false;
  }
}

const skipReason = hasExplicitIsolatedTestDatabase()
  ? false
  : 'Requires the explicitly enabled, isolated localhost baye_test PostgreSQL database from BAYE Core Tests.';

test('OWNER PostgreSQL lifecycle: enrollment, code, WebAuthn gate, sessions, devices, lockout and bounded cleanup', {
  skip: skipReason,
}, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  const ownerId = 'owner-integration-' + crypto.randomUUID();
  const initialCode = 'owner-test-code-2026';
  const replacementCode = 'owner-test-replacement-2026';
  let registrationSequence = 0;
  let authenticationSequence = 0;
  const registrationRequests = [];
  const authenticationAllowLists = [];
  const issuedCredentialIds = [];

  const webauthn = {
    async generateRegistrationOptions(options) {
      registrationRequests.push(options);
      registrationSequence += 1;
      return { challenge: 'owner-test-register-' + registrationSequence };
    },
    async verifyRegistrationResponse({ response }) {
      if (response?.proof === 'invalid') return { verified: false };
      registrationSequence += 1;
      const credentialId = 'test-credential-' + registrationSequence;
      issuedCredentialIds.push(credentialId);
      return {
        verified: true,
        registrationInfo: {
          credential: {
            id: credentialId,
            publicKey: Buffer.from('test-public-key-' + credentialId),
            counter: 0,
            transports: ['internal'],
          },
          credentialDeviceType: 'singleDevice',
          credentialBackedUp: false,
          userVerified: response?.userVerified !== false,
        },
      };
    },
    async generateAuthenticationOptions(options) {
      authenticationAllowLists.push((options.allowCredentials || []).map(item => item.id));
      authenticationSequence += 1;
      return { challenge: 'owner-test-authenticate-' + authenticationSequence };
    },
    async verifyAuthenticationResponse({ response, credential }) {
      if (response?.proof === 'invalid') return { verified: false };
      return {
        verified: true,
        authenticationInfo: {
          userVerified: response?.userVerified !== false,
          newCounter: Number(credential.counter) + 1,
        },
      };
    },
  };

  const store = createOwnerSecurityStore({
    pool,
    ownerId,
    rpID: 'example.com',
    expectedOrigin: 'https://example.com',
    webauthn,
  });

  try {
    const before = await store.getSecurityStatus();
    assert.equal(before.initialized, false);
    assert.equal(before.activePasskeys, 0);

    const rejectedPhrase = await store.startInitialEnrollment({
      legacyPhrase: 'incorrect legacy phrase for isolated test',
      verifyLegacyPhrase: async () => false,
    });
    assert.equal(rejectedPhrase.status, 'unauthorized');

    const failedRegistration = await store.startInitialEnrollment({
      legacyPhrase: 'valid isolated legacy proof',
      verifyLegacyPhrase: async value => value === 'valid isolated legacy proof',
      label: 'Samsung test',
    });
    assert.equal(failedRegistration.status, 'ok');
    assert.equal(registrationRequests.at(-1).authenticatorSelection.authenticatorAttachment, 'platform');
    assert.equal(registrationRequests.at(-1).authenticatorSelection.residentKey, 'required');
    assert.equal(registrationRequests.at(-1).authenticatorSelection.userVerification, 'required');

    const invalidSignature = await store.finishInitialEnrollment({
      ceremonyId: failedRegistration.ceremonyId,
      response: { proof: 'invalid' },
      newPassphrase: initialCode,
    });
    assert.equal(invalidSignature.status, 'verification-failed');

    const failedUserVerification = await store.startInitialEnrollment({
      legacyPhrase: 'valid isolated legacy proof',
      verifyLegacyPhrase: async value => value === 'valid isolated legacy proof',
      label: 'Samsung test',
    });
    const unverifiedRegistration = await store.finishInitialEnrollment({
      ceremonyId: failedUserVerification.ceremonyId,
      response: { proof: 'valid', userVerified: false },
      newPassphrase: initialCode,
    });
    assert.equal(unverifiedRegistration.status, 'user-verification-required');

    const enrollment = await store.startInitialEnrollment({
      legacyPhrase: 'valid isolated legacy proof',
      verifyLegacyPhrase: async value => value === 'valid isolated legacy proof',
      label: 'Samsung test',
    });
    const enrolled = await store.finishInitialEnrollment({
      ceremonyId: enrollment.ceremonyId,
      response: { proof: 'valid', userVerified: true },
      newPassphrase: initialCode,
      label: 'Samsung test',
    });
    assert.equal(enrolled.status, 'ok');
    const firstPasskeyId = enrolled.passkeyId;
    const firstCredentialId = issuedCredentialIds.at(-1);

    const badCode = await store.beginLogin('wrong-owner-test-code');
    assert.equal(badCode.status, 'invalid');

    const firstPreAuth = await store.beginLogin(initialCode);
    assert.equal(firstPreAuth.status, 'ok');
    assert.equal(firstPreAuth.expiresInSeconds, 300);
    assert.equal(await store.resolveSession('Bearer ' + firstPreAuth.preAuthToken), null);

    const failedAuthOptions = await store.startAuthentication(firstPreAuth.preAuthToken);
    assert.equal(failedAuthOptions.status, 'ok');
    const failedAuth = await store.finishAuthentication({
      preAuthToken: firstPreAuth.preAuthToken,
      ceremonyId: failedAuthOptions.ceremonyId,
      response: { id: firstCredentialId, proof: 'invalid' },
    });
    assert.equal(failedAuth.status, 'verification-failed');

    const replayedAuth = await store.finishAuthentication({
      preAuthToken: firstPreAuth.preAuthToken,
      ceremonyId: failedAuthOptions.ceremonyId,
      response: { id: firstCredentialId, proof: 'valid' },
    });
    assert.equal(replayedAuth.status, 'challenge-invalid');

    const firstLogin = await store.beginLogin(initialCode);
    const firstAuthOptions = await store.startAuthentication(firstLogin.preAuthToken);
    const firstAuth = await store.finishAuthentication({
      preAuthToken: firstLogin.preAuthToken,
      ceremonyId: firstAuthOptions.ceremonyId,
      response: { id: firstCredentialId, proof: 'valid', userVerified: true },
    });
    assert.equal(firstAuth.status, 'ok');
    assert.equal(firstAuth.expiresInSeconds, 900);
    const firstPrincipal = await store.resolveSession('Bearer ' + firstAuth.sessionToken);
    assert.equal(firstPrincipal?.id, ownerId);
    assert.equal(firstPrincipal?.role, 'owner');

    const addDeviceOptions = await store.startAdditionalRegistration(
      'Bearer ' + firstAuth.sessionToken,
      'Appareil de secours',
    );
    assert.equal(addDeviceOptions.status, 'ok');
    const addedDevice = await store.finishAdditionalRegistration(
      'Bearer ' + firstAuth.sessionToken,
      {
        ceremonyId: addDeviceOptions.ceremonyId,
        response: { proof: 'valid', userVerified: true },
        label: 'Appareil de secours',
      },
    );
    assert.equal(addedDevice.status, 'ok');
    const secondPasskeyId = addedDevice.passkeyId;
    const secondCredentialId = issuedCredentialIds.at(-1);

    const listed = await store.listPasskeys();
    assert.equal(listed.filter(item => item.status === 'active').length, 2);

    const revoked = await store.revokePasskey('Bearer ' + firstAuth.sessionToken, firstPasskeyId);
    assert.equal(revoked.status, 'ok');
    assert.equal(await store.resolveSession('Bearer ' + firstAuth.sessionToken), null);

    const secondPreAuth = await store.beginLogin(initialCode);
    const secondAuthOptions = await store.startAuthentication(secondPreAuth.preAuthToken);
    assert.deepEqual(authenticationAllowLists.at(-1), [secondCredentialId]);
    const secondAuth = await store.finishAuthentication({
      preAuthToken: secondPreAuth.preAuthToken,
      ceremonyId: secondAuthOptions.ceremonyId,
      response: { id: secondCredentialId, proof: 'valid', userVerified: true },
    });
    assert.equal(secondAuth.status, 'ok');

    const changed = await store.changePassphrase(
      'Bearer ' + secondAuth.sessionToken,
      initialCode,
      replacementCode,
    );
    assert.deepEqual(changed, { status: 'ok', sessionsRevoked: true });
    assert.equal(await store.resolveSession('Bearer ' + secondAuth.sessionToken), null);
    assert.equal((await store.beginLogin(initialCode)).status, 'invalid');

    const newCodePreAuth = await store.beginLogin(replacementCode);
    assert.equal(newCodePreAuth.status, 'ok');
    const unverifiedAuthOptions = await store.startAuthentication(newCodePreAuth.preAuthToken);
    const unverifiedAuth = await store.finishAuthentication({
      preAuthToken: newCodePreAuth.preAuthToken,
      ceremonyId: unverifiedAuthOptions.ceremonyId,
      response: { id: secondCredentialId, proof: 'valid', userVerified: false },
    });
    assert.equal(unverifiedAuth.status, 'user-verification-required');

    const finalPreAuth = await store.beginLogin(replacementCode);
    const finalAuthOptions = await store.startAuthentication(finalPreAuth.preAuthToken);
    const finalAuth = await store.finishAuthentication({
      preAuthToken: finalPreAuth.preAuthToken,
      ceremonyId: finalAuthOptions.ceremonyId,
      response: { id: secondCredentialId, proof: 'valid', userVerified: true },
    });
    assert.equal(finalAuth.status, 'ok');

    const lastPasskey = await store.revokePasskey(
      'Bearer ' + finalAuth.sessionToken,
      secondPasskeyId,
    );
    assert.equal(lastPasskey.status, 'last-passkey');

    for (let attempt = 0; attempt < 5; attempt += 1) {
      assert.equal((await store.beginLogin('incorrect-owner-code-' + attempt)).status, 'invalid');
    }
    assert.equal((await store.beginLogin(replacementCode)).status, 'locked');

    const stalePreAuthHash = crypto.randomBytes(32).toString('hex');
    const oldConsumedPreAuthHash = crypto.randomBytes(32).toString('hex');
    const livePreAuthHash = crypto.randomBytes(32).toString('hex');
    await pool.query(
      'INSERT INTO baye_owner_preauth (token_hash, owner_id, expires_at) VALUES ' +
      '($1, $4, NOW() - INTERVAL \'1 second\'), ' +
      '($2, $4, NOW() + INTERVAL \'1 day\'), ' +
      '($3, $4, NOW() + INTERVAL \'1 day\')',
      [stalePreAuthHash, oldConsumedPreAuthHash, livePreAuthHash, ownerId],
    );
    await pool.query(
      'UPDATE baye_owner_preauth SET consumed_at = NOW() - INTERVAL \'2 days\' WHERE token_hash = $1',
      [oldConsumedPreAuthHash],
    );

    const staleChallengeId = crypto.randomUUID();
    const oldConsumedChallengeId = crypto.randomUUID();
    const liveChallengeId = crypto.randomUUID();
    await pool.query(
      'INSERT INTO baye_owner_challenges (id, owner_id, challenge, purpose, expires_at, consumed_at) VALUES ' +
      '($1, $4, $5, \'authentication\', NOW() - INTERVAL \'1 second\', NULL), ' +
      '($2, $4, $6, \'authentication\', NOW() + INTERVAL \'1 day\', NOW() - INTERVAL \'2 days\'), ' +
      '($3, $4, $7, \'authentication\', NOW() + INTERVAL \'1 day\', NULL)',
      [staleChallengeId, oldConsumedChallengeId, liveChallengeId, ownerId,
        'stale-challenge-' + crypto.randomUUID(),
        'old-consumed-challenge-' + crypto.randomUUID(),
        'live-challenge-' + crypto.randomUUID()],
    );

    const cleanup = await store.purgeExpiredArtifacts({ force: true });
    assert.deepEqual(cleanup, {
      skipped: false,
      preauthDeleted: 2,
      challengesDeleted: 2,
    });

    const cleanupRows = await pool.query(
      'SELECT ' +
      'EXISTS (SELECT 1 FROM baye_owner_preauth WHERE token_hash = $1) AS live_preauth, ' +
      'EXISTS (SELECT 1 FROM baye_owner_preauth WHERE token_hash IN ($2, $3)) AS stale_preauth, ' +
      'EXISTS (SELECT 1 FROM baye_owner_challenges WHERE id = $4) AS live_challenge, ' +
      'EXISTS (SELECT 1 FROM baye_owner_challenges WHERE id IN ($5, $6)) AS stale_challenges',
      [livePreAuthHash, stalePreAuthHash, oldConsumedPreAuthHash,
        liveChallengeId, staleChallengeId, oldConsumedChallengeId],
    );
    assert.equal(cleanupRows.rows[0].live_preauth, true);
    assert.equal(cleanupRows.rows[0].stale_preauth, false);
    assert.equal(cleanupRows.rows[0].live_challenge, true);
    assert.equal(cleanupRows.rows[0].stale_challenges, false);

    const sessionsRemain = await pool.query(
      'SELECT COUNT(*)::int AS count FROM baye_owner_sessions WHERE owner_id = $1',
      [ownerId],
    );
    assert.ok(Number(sessionsRemain.rows[0].count) >= 1, 'session history is not part of the transient-data purge');
  } finally {
    await pool.query('DELETE FROM baye_owner_sessions WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.query('DELETE FROM baye_owner_challenges WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.query('DELETE FROM baye_owner_preauth WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.query('DELETE FROM baye_owner_security WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.end();
  }
});
