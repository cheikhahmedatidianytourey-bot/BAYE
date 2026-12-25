import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { createOwnerSecurityStore } from '../server/owner-security.js';

const RP_ID = 'baye-owner.test';
const ORIGIN = 'https://baye-owner.test';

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

function cborHead(major, value) {
  const n = BigInt(value);
  if (n < 0n) throw new RangeError('CBOR length/value cannot be negative here.');
  if (n < 24n) return Buffer.from([(major << 5) | Number(n)]);
  if (n <= 0xffn) return Buffer.from([(major << 5) | 24, Number(n)]);
  if (n <= 0xffffn) {
    const out = Buffer.alloc(3);
    out[0] = (major << 5) | 25;
    out.writeUInt16BE(Number(n), 1);
    return out;
  }
  if (n <= 0xffffffffn) {
    const out = Buffer.alloc(5);
    out[0] = (major << 5) | 26;
    out.writeUInt32BE(Number(n), 1);
    return out;
  }
  const out = Buffer.alloc(9);
  out[0] = (major << 5) | 27;
  out.writeBigUInt64BE(n, 1);
  return out;
}

function encodeCbor(value) {
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const bytes = Buffer.from(value);
    return Buffer.concat([cborHead(2, bytes.length), bytes]);
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    if (value >= 0) return cborHead(0, value);
    return cborHead(1, -1 - value);
  }
  if (Array.isArray(value)) {
    return Buffer.concat([cborHead(4, value.length), ...value.map(encodeCbor)]);
  }
  if (value instanceof Map) {
    const entries = [...value.entries()];
    return Buffer.concat([
      cborHead(5, entries.length),
      ...entries.flatMap(([key, item]) => [encodeCbor(key), encodeCbor(item)]),
    ]);
  }
  throw new TypeError('Unsupported value in minimal test CBOR encoder.');
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest();
}

function makeAuthenticatorData({ rpID, flags, counter, suffix = Buffer.alloc(0) }) {
  const header = Buffer.alloc(37);
  sha256(rpID).copy(header, 0);
  header[32] = flags;
  header.writeUInt32BE(counter, 33);
  return Buffer.concat([header, suffix]);
}

function createSoftwareAuthenticator() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const jwk = publicKey.export({ format: 'jwk' });
  const credentialId = crypto.randomBytes(32);
  const credentialIdText = base64url(credentialId);
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');

  const coseKey = encodeCbor(new Map([
    [1, 2],       // EC2
    [3, -7],      // ES256
    [-1, 1],      // P-256
    [-2, x],
    [-3, y],
  ]));
  const aaguid = Buffer.alloc(16);

  function clientData(type, challenge, origin = ORIGIN) {
    return Buffer.from(JSON.stringify({
      type,
      challenge,
      origin,
      crossOrigin: false,
    }), 'utf8');
  }

  function registrationResponse(challenge, { origin = ORIGIN } = {}) {
    const clientDataJSON = clientData('webauthn.create', challenge, origin);
    const credentialData = Buffer.concat([
      aaguid,
      Buffer.from([credentialId.length >> 8, credentialId.length & 0xff]),
      credentialId,
      coseKey,
    ]);
    const authenticatorData = makeAuthenticatorData({
      rpID: RP_ID,
      flags: 0x45, // UP + UV + AT
      counter: 0,
      suffix: credentialData,
    });
    const attestationObject = encodeCbor(new Map([
      ['fmt', 'none'],
      ['attStmt', new Map()],
      ['authData', authenticatorData],
    ]));

    return {
      id: credentialIdText,
      rawId: credentialIdText,
      type: 'public-key',
      response: {
        clientDataJSON: base64url(clientDataJSON),
        attestationObject: base64url(attestationObject),
        transports: ['internal'],
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  function authenticationResponse(challenge, {
    counter = 1,
    origin = ORIGIN,
    tamperSignature = false,
  } = {}) {
    const clientDataJSON = clientData('webauthn.get', challenge, origin);
    const authenticatorData = makeAuthenticatorData({
      rpID: RP_ID,
      flags: 0x05, // UP + UV
      counter,
    });
    const signedBytes = Buffer.concat([authenticatorData, sha256(clientDataJSON)]);
    const signature = crypto.sign('sha256', signedBytes, privateKey);
    if (tamperSignature) signature[signature.length - 1] ^= 0x01;

    return {
      id: credentialIdText,
      rawId: credentialIdText,
      type: 'public-key',
      response: {
        clientDataJSON: base64url(clientDataJSON),
        authenticatorData: base64url(authenticatorData),
        signature: base64url(signature),
        userHandle: null,
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  return { credentialIdText, registrationResponse, authenticationResponse };
}

const skipReason = hasExplicitIsolatedTestDatabase()
  ? false
  : 'Requires the explicitly enabled, isolated localhost baye_test PostgreSQL database from BAYE Core Tests.';

test('OWNER uses real WebAuthn signature verification with a locally generated P-256 authenticator', {
  skip: skipReason,
}, async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  const ownerId = 'owner-webauthn-crypto-' + crypto.randomUUID();
  const passphrase = 'owner-crypto-test-code-2026';
  const authenticator = createSoftwareAuthenticator();
  const store = createOwnerSecurityStore({
    pool,
    ownerId,
    rpID: RP_ID,
    expectedOrigin: ORIGIN,
    // Deliberately no injected WebAuthn adapter: production SimpleWebAuthn functions are used.
  });

  const legacyProof = 'valid isolated legacy proof';

  try {
    const wrongChallenge = await store.startInitialEnrollment({
      legacyPhrase: legacyProof,
      verifyLegacyPhrase: async value => value === legacyProof,
      label: 'Authentificateur logiciel de test',
    });
    assert.equal(wrongChallenge.status, 'ok');

    const rejectedRegistration = await store.finishInitialEnrollment({
      ceremonyId: wrongChallenge.ceremonyId,
      response: authenticator.registrationResponse(wrongChallenge.options.challenge + '-wrong'),
      newPassphrase: passphrase,
    });
    assert.equal(rejectedRegistration.status, 'verification-failed');

    const registration = await store.startInitialEnrollment({
      legacyPhrase: legacyProof,
      verifyLegacyPhrase: async value => value === legacyProof,
      label: 'Authentificateur logiciel de test',
    });
    assert.equal(registration.status, 'ok');
    assert.equal(registration.options.authenticatorSelection.userVerification, 'required');

    const enrolled = await store.finishInitialEnrollment({
      ceremonyId: registration.ceremonyId,
      response: authenticator.registrationResponse(registration.options.challenge),
      newPassphrase: passphrase,
      label: 'Authentificateur logiciel de test',
    });
    assert.equal(enrolled.status, 'ok');

    const badSignatureLogin = await store.beginLogin(passphrase);
    assert.equal(badSignatureLogin.status, 'ok');
    const badSignatureOptions = await store.startAuthentication(badSignatureLogin.preAuthToken);
    assert.equal(badSignatureOptions.status, 'ok');
    const badSignature = await store.finishAuthentication({
      preAuthToken: badSignatureLogin.preAuthToken,
      ceremonyId: badSignatureOptions.ceremonyId,
      response: authenticator.authenticationResponse(badSignatureOptions.options.challenge, {
        tamperSignature: true,
      }),
    });
    assert.equal(badSignature.status, 'verification-failed');

    const wrongOriginLogin = await store.beginLogin(passphrase);
    const wrongOriginOptions = await store.startAuthentication(wrongOriginLogin.preAuthToken);
    const wrongOrigin = await store.finishAuthentication({
      preAuthToken: wrongOriginLogin.preAuthToken,
      ceremonyId: wrongOriginOptions.ceremonyId,
      response: authenticator.authenticationResponse(wrongOriginOptions.options.challenge, {
        origin: 'https://attacker.invalid',
      }),
    });
    assert.equal(wrongOrigin.status, 'verification-failed');

    const validLogin = await store.beginLogin(passphrase);
    const validOptions = await store.startAuthentication(validLogin.preAuthToken);
    assert.equal(validOptions.status, 'ok');
    assert.deepEqual(validOptions.options.allowCredentials.map(item => item.id), [
      authenticator.credentialIdText,
    ]);

    const authenticated = await store.finishAuthentication({
      preAuthToken: validLogin.preAuthToken,
      ceremonyId: validOptions.ceremonyId,
      response: authenticator.authenticationResponse(validOptions.options.challenge, { counter: 1 }),
    });
    assert.equal(authenticated.status, 'ok');
    assert.equal(authenticated.expiresInSeconds, 900);
    const principal = await store.resolveSession('Bearer ' + authenticated.sessionToken);
    assert.equal(principal?.id, ownerId);
    assert.equal(principal?.role, 'owner');

    const replayLogin = await store.beginLogin(passphrase);
    const replayOptions = await store.startAuthentication(replayLogin.preAuthToken);
    const replayedCounter = await store.finishAuthentication({
      preAuthToken: replayLogin.preAuthToken,
      ceremonyId: replayOptions.ceremonyId,
      // Counter 1 was already accepted. The actual verifier must reject it again.
      response: authenticator.authenticationResponse(replayOptions.options.challenge, { counter: 1 }),
    });
    assert.equal(replayedCounter.status, 'verification-failed');
    const principalAfterRejectedReplay = await store.resolveSession('Bearer ' + authenticated.sessionToken);
    assert.equal(principalAfterRejectedReplay?.id, ownerId, 'a rejected replay must not revoke the previously issued valid session');
  } finally {
    await pool.query('DELETE FROM baye_owner_sessions WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.query('DELETE FROM baye_owner_challenges WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.query('DELETE FROM baye_owner_preauth WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.query('DELETE FROM baye_owner_security WHERE owner_id = $1', [ownerId]).catch(() => {});
    await pool.end();
  }
});
