import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Pool } from 'pg';
import { createOwnerWebAuthnStore } from '../server/owner-webauthn-store.js';

const databaseUrl = process.env.DATABASE_URL;

function createTestPool(max) {
  const url = new URL(databaseUrl);
  const config = process.env.PGHOST
    ? {
        user: process.env.PGUSER || decodeURIComponent(url.username),
        password: process.env.PGPASSWORD || decodeURIComponent(url.password),
        database: process.env.PGDATABASE || decodeURIComponent(url.pathname.slice(1)),
        host: process.env.PGHOST,
        port: Number(process.env.PGPORT || url.port || 5432),
        max,
      }
    : { connectionString: databaseUrl, max };

  return new Pool(config);
}

test('PostgreSQL atomically accepts only one concurrent positive counter update', {
  skip: !databaseUrl ? 'DATABASE_URL is not configured' : false,
}, async () => {
  const pool = createTestPool(4);
  const ownerId = 'owner-race-' + crypto.randomUUID();
  const credentialId = 'credential-race-' + crypto.randomUUID();

  try {
    await pool.query(
      `INSERT INTO baye_owner_passkeys
        (owner_id, credential_id, public_key, counter, transports, device_type, backed_up)
       VALUES ($1, $2, $3, 7, ARRAY['internal'], 'singleDevice', FALSE)`,
      [ownerId, credentialId, Buffer.from('aabbcc', 'hex')],
    );

    const store = createOwnerWebAuthnStore({ pool, ownerId });
    const outcomes = await Promise.all([
      store.updateCredentialCounter(credentialId, 7, 8),
      store.updateCredentialCounter(credentialId, 7, 8),
    ]);

    assert.equal(outcomes.filter(Boolean).length, 1, 'exactly one concurrent compare-and-swap must win');
    const saved = await pool.query(
      'SELECT counter FROM baye_owner_passkeys WHERE owner_id = $1 AND credential_id = $2',
      [ownerId, credentialId],
    );
    assert.equal(Number(saved.rows[0]?.counter), 8);
  } finally {
    await pool.query('DELETE FROM baye_owner_passkeys WHERE owner_id = $1', [ownerId]);
    await pool.end();
  }
});

test('PostgreSQL consumes the first OWNER enrollment authorization exactly once under concurrency', {
  skip: !databaseUrl ? 'DATABASE_URL is not configured' : false,
}, async () => {
  const pool = createTestPool(4);
  const ownerId = 'owner-enrollment-race-' + crypto.randomUUID();

  try {
    const store = createOwnerWebAuthnStore({ pool, ownerId });
    const outcomes = await Promise.all([
      store.consumeEnrollmentAuthorization(),
      store.consumeEnrollmentAuthorization(),
      store.consumeEnrollmentAuthorization(),
      store.consumeEnrollmentAuthorization(),
    ]);

    assert.equal(outcomes.filter(Boolean).length, 1, 'exactly one concurrent enrollment authorization must be consumed');
    const saved = await pool.query(
      'SELECT consumed_at FROM baye_owner_enrollment_authorizations WHERE owner_id = $1',
      [ownerId],
    );
    assert.ok(saved.rows[0]?.consumed_at, 'the one-time authorization must be persisted as consumed');
  } finally {
    await pool.query('DELETE FROM baye_owner_enrollment_authorizations WHERE owner_id = $1', [ownerId]);
    await pool.end();
  }
});

test('PostgreSQL permits authenticators whose WebAuthn counter remains zero', {
  skip: !databaseUrl ? 'DATABASE_URL is not configured' : false,
}, async () => {
  const pool = createTestPool(4);
  const ownerId = 'owner-zero-' + crypto.randomUUID();
  const credentialId = 'credential-zero-' + crypto.randomUUID();

  try {
    await pool.query(
      `INSERT INTO baye_owner_passkeys
        (owner_id, credential_id, public_key, counter, transports, device_type, backed_up)
       VALUES ($1, $2, $3, 0, ARRAY['internal'], 'multiDevice', TRUE)`,
      [ownerId, credentialId, Buffer.from('ddeeff', 'hex')],
    );

    const store = createOwnerWebAuthnStore({ pool, ownerId });
    assert.equal(await store.updateCredentialCounter(credentialId, 0, 0), true);
    const saved = await pool.query(
      'SELECT counter FROM baye_owner_passkeys WHERE owner_id = $1 AND credential_id = $2',
      [ownerId, credentialId],
    );
    assert.equal(Number(saved.rows[0]?.counter), 0);
  } finally {
    await pool.query('DELETE FROM baye_owner_passkeys WHERE owner_id = $1', [ownerId]);
    await pool.end();
  }
});


test('PostgreSQL atomically consumes enrollment authorization and saves one registration challenge', {
  skip: !databaseUrl ? 'DATABASE_URL is not configured' : false,
}, async () => {
  const pool = createTestPool(4);
  const ownerId = 'owner-atomic-enrollment-' + crypto.randomUUID();

  try {
    const store = createOwnerWebAuthnStore({ pool, ownerId });
    const challenges = Array.from(
      { length: 8 },
      (_, index) => `registration-challenge-${index}-${crypto.randomUUID()}`,
    );

    const outcomes = await Promise.all(
      challenges.map(challenge =>
        store.consumeEnrollmentAuthorizationAndSaveChallenge(challenge)
      ),
    );

    assert.equal(
      outcomes.filter(Boolean).length,
      1,
      'exactly one concurrent registration attempt must succeed',
    );

    const saved = await pool.query(
      `SELECT purpose, challenge, consumed_at
         FROM baye_owner_webauthn_challenges
        WHERE owner_id = $1`,
      [ownerId],
    );

    assert.equal(saved.rows.length, 1, 'exactly one registration challenge must be saved');
    assert.equal(saved.rows[0].purpose, 'registration');
    assert.ok(challenges.includes(saved.rows[0].challenge));
    assert.ok(saved.rows[0].consumed_at === null);

    const authorization = await pool.query(
      'SELECT consumed_at FROM baye_owner_enrollment_authorizations WHERE owner_id = $1',
      [ownerId],
    );
    assert.ok(authorization.rows[0]?.consumed_at);

    const replay = await store.consumeEnrollmentAuthorizationAndSaveChallenge(
      'registration-replay-' + crypto.randomUUID(),
    );
    assert.equal(replay, false, 'a consumed authorization must not be reused');
  } finally {
    await pool.query('DELETE FROM baye_owner_webauthn_challenges WHERE owner_id = $1', [ownerId]);
    await pool.query('DELETE FROM baye_owner_enrollment_authorizations WHERE owner_id = $1', [ownerId]);
    await pool.end();
  }
});

test('PostgreSQL refuses initial enrollment when an active passkey already exists', {
  skip: !databaseUrl ? 'DATABASE_URL is not configured' : false,
}, async () => {
  const pool = createTestPool(2);
  const ownerId = 'owner-already-enrolled-' + crypto.randomUUID();
  const credentialId = 'credential-existing-' + crypto.randomUUID();

  try {
    await pool.query(
      `INSERT INTO baye_owner_passkeys
        (owner_id, credential_id, public_key, counter, transports, device_type, backed_up)
       VALUES ($1, $2, $3, 0, ARRAY['internal'], 'singleDevice', FALSE)`,
      [ownerId, credentialId, Buffer.from('aabbcc', 'hex')],
    );

    const store = createOwnerWebAuthnStore({ pool, ownerId });
    const result = await store.consumeEnrollmentAuthorizationAndSaveChallenge(
      'registration-blocked-' + crypto.randomUUID(),
    );

    assert.equal(result, false);

    const authorization = await pool.query(
      'SELECT owner_id FROM baye_owner_enrollment_authorizations WHERE owner_id = $1',
      [ownerId],
    );
    assert.equal(authorization.rows.length, 0, 'authorization must roll back');

    const challenges = await pool.query(
      'SELECT id FROM baye_owner_webauthn_challenges WHERE owner_id = $1',
      [ownerId],
    );
    assert.equal(challenges.rows.length, 0, 'no registration challenge may be saved');
  } finally {
    await pool.query('DELETE FROM baye_owner_webauthn_challenges WHERE owner_id = $1', [ownerId]);
    await pool.query('DELETE FROM baye_owner_enrollment_authorizations WHERE owner_id = $1', [ownerId]);
    await pool.query('DELETE FROM baye_owner_passkeys WHERE owner_id = $1', [ownerId]);
    await pool.end();
  }
});
