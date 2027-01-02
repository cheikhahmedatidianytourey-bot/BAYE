import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { createOwnerWebAuthnRouter } from '../server/owner-webauthn-router.js';

async function runRequest(path, body, overrides = {}) {
  const calls = { verify: 0, sessions: 0 };
  const store = {
    consumeChallenge: async () => true,
    getActiveCredential: async () => ({
      id: 'credential-1',
      publicKey: Buffer.from('aabb', 'hex'),
      counter: 1,
      transports: ['internal'],
    }),
    updateCredentialCounter: async () => true,
    createSession: async () => {
      calls.sessions++;
      return { token: 'test-session-token', expiresIn: 600 };
    },
    saveCredential: async () => true,
    getStatus: async () => ({ enrolled: false }),
    consumeEnrollmentAuthorizationAndSaveChallenge: async () => true,
    ...overrides.store,
  };

  const app = express();
  app.use(express.json());
  app.use(createOwnerWebAuthnRouter({
    store,
    limiter: (_req, _res, next) => next(),
    authenticateOwner: (_req, _res, next) => next(),
    origin: 'https://baye-app.onrender.com',
    rpId: 'baye-app.onrender.com',
    ownerId: 'owner-test',
    enrollmentTokenHash: 'a'.repeat(64),
    verifyEnrollmentToken: () => true,
    generateRegistrationOptions: async () => ({
      challenge: 'registration-challenge',
    }),
    verifyRegistrationResponse: async (args) => {
      calls.verify++;
      calls.registrationArgs = args;
      return overrides.registrationResult ?? {
        verified: true,
        registrationInfo: {
          userVerified: true,
          credential: {
            id: 'new-credential',
            publicKey: Buffer.from('aabb', 'hex'),
            counter: 0,
            transports: ['internal'],
          },
          credentialDeviceType: 'singleDevice',
          credentialBackedUp: false,
        },
      };
    },
    generateAuthenticationOptions: async () => ({
      challenge: 'auth-challenge',
    }),
    verifyAuthenticationResponse: async (args) => {
      calls.verify++;
      calls.authenticationArgs = args;
      return overrides.authenticationResult ?? {
        verified: true,
        authenticationInfo: {
          userVerified: true,
          newCounter: 2,
        },
      };
    },
  }));

  const server = createServer(app);
  await new Promise(resolve =>
    server.listen(0, '127.0.0.1', resolve)
  );

  try {
    const address = server.address();
    const response = await fetch(
      `http://127.0.0.1:${address.port}${path}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }
    );
    return { response, calls };
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('authentification transmet les paramètres WebAuthn attendus', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/auth/verify',
    { challenge: 'challenge-1', response: { id: 'credential-1' } },
  );

  assert.equal(response.status, 200);
  assert.equal(calls.authenticationArgs.expectedOrigin, 'https://baye-app.onrender.com');
  assert.equal(calls.authenticationArgs.expectedRPID, 'baye-app.onrender.com');
  assert.equal(calls.authenticationArgs.requireUserVerification, true);
  assert.equal(calls.sessions, 1);
});

test('un challenge absent est refusé', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/auth/verify',
    { response: { id: 'credential-1' } },
  );

  assert.equal(response.status, 400);
  assert.equal(calls.verify, 0);
  assert.equal(calls.sessions, 0);
});

test('une passkey inconnue est refusée', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/auth/verify',
    { challenge: 'challenge-1', response: { id: 'unknown' } },
    { store: { getActiveCredential: async () => null } },
  );

  assert.equal(response.status, 401);
  assert.equal(calls.verify, 0);
  assert.equal(calls.sessions, 0);
});

test('une signature invalide ne crée aucune session', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/auth/verify',
    { challenge: 'challenge-1', response: { id: 'credential-1' } },
    { authenticationResult: {
      verified: false,
      authenticationInfo: { userVerified: true, newCounter: 2 },
    } },
  );

  assert.equal(response.status, 401);
  assert.equal(calls.sessions, 0);
});

test('une vérification utilisateur refusée ne crée aucune session', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/auth/verify',
    { challenge: 'challenge-1', response: { id: 'credential-1' } },
    { authenticationResult: {
      verified: true,
      authenticationInfo: { userVerified: false, newCounter: 2 },
    } },
  );

  assert.equal(response.status, 401);
  assert.equal(calls.sessions, 0);
});

test('inscription transmet les paramètres WebAuthn attendus', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/register/verify',
    { challenge: 'registration-1', response: { id: 'new-credential' } },
  );

  assert.equal(response.status, 201);
  assert.equal(calls.registrationArgs.expectedOrigin, 'https://baye-app.onrender.com');
  assert.equal(calls.registrationArgs.expectedRPID, 'baye-app.onrender.com');
  assert.equal(calls.registrationArgs.requireUserVerification, true);
  assert.equal(calls.sessions, 1);
});

test('inscription invalide ne crée aucune session', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/register/verify',
    { challenge: 'registration-1', response: { id: 'new-credential' } },
    { registrationResult: { verified: false, registrationInfo: null } },
  );

  assert.equal(response.status, 401);
  assert.equal(calls.sessions, 0);
});

test('inscription refuse userVerified false', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/register/verify',
    { challenge: 'registration-1', response: { id: 'new-credential' } },
    { registrationResult: {
      verified: true,
      registrationInfo: { userVerified: false },
    } },
  );

  assert.equal(response.status, 401);
  assert.equal(calls.sessions, 0);
});

test('un challenge déjà consommé est refusé', async () => {
  const { response, calls } = await runRequest(
    '/webauthn/register/verify',
    { challenge: 'registration-1', response: { id: 'new-credential' } },
    { store: { consumeChallenge: async () => false } },
  );

  assert.equal(response.status, 400);
  assert.equal(calls.verify, 0);
  assert.equal(calls.sessions, 0);
});
