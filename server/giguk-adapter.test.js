import test from 'node:test';
import assert from 'node:assert/strict';
import { runGiguk, GigukAdapterError } from './giguk-adapter.js';

const env = {
  NODE_ENV: 'production',
  GIGUK_BASE_URL: 'https://giguk.example.com',
  GIGUK_API_KEY: 'x'.repeat(48)
};

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

test('GIGUÉK adapter requires V044 durable journaling before returning output', async () => {
  const seen = [];
  const result = await runGiguk({
    goal: 'Résous ce problème',
    taskType: 'analysis',
    module: 'studio',
    constraints: ['Citer les incertitudes'],
    env,
    fetchImpl: async (url, options) => {
      seen.push({ url, options, body: JSON.parse(options.body) });
      if (url.endsWith('/giguk/run')) return jsonResponse(200, { ok: true, core: 'GIGUÉK', version: '0.1.0', engine: 'primary', output: 'Résultat vérifiable.' });
      return jsonResponse(200, { ok: true, journal: { status: 'committed', lot_id: 'baye-test', partition: 0 } });
    }
  });
  assert.equal(seen.length, 2);
  assert.equal(seen[0].url, 'https://giguk.example.com/giguk/run');
  assert.deepEqual(seen[0].body, { goal: 'Résous ce problème', taskType: 'analysis', outputFormat: 'text', constraints: ['Citer les incertitudes'] });
  assert.equal(seen[1].url, 'https://giguk.example.com/giguk/journal');
  assert.equal(seen[1].body.module, 'studio');
  assert.equal(seen[1].body.status, 'completed');
  assert.match(seen[1].body.event_id, /^[0-9a-f-]{36}$/i);
  assert.match(seen[1].body.input_sha256, /^[0-9a-f]{64}$/);
  assert.match(seen[1].body.output_sha256, /^[0-9a-f]{64}$/);
  assert.equal(result.output, 'Résultat vérifiable.');
  assert.equal(result.journal.status, 'committed');
});

test('GIGUÉK adapter refuses missing credentials', async () => {
  await assert.rejects(
    runGiguk({ goal: 'test', env: { NODE_ENV: 'production' } }),
    (error) => error instanceof GigukAdapterError && error.code === 'GIGUK_NOT_CONFIGURED' && error.status === 503
  );
});

test('GIGUÉK adapter requires HTTPS in production', async () => {
  await assert.rejects(
    runGiguk({ goal: 'test', env: { ...env, GIGUK_BASE_URL: 'http://giguk.example.com' } }),
    (error) => error.code === 'GIGUK_INVALID_URL'
  );
});

test('GIGUÉK adapter maps upstream failures without forwarding provider details', async () => {
  await assert.rejects(
    runGiguk({ goal: 'test', env, fetchImpl: async () => jsonResponse(429, { ok: false, error: { code: 'RATE_LIMITED', message: 'private detail' } }) }),
    (error) => error.code === 'GIGUK_RATE_LIMITED' && error.status === 429 && !error.message.includes('private detail')
  );
});

test('GIGUÉK adapter rejects malformed and empty results', async () => {
  await assert.rejects(
    runGiguk({ goal: 'test', env, fetchImpl: async () => new Response('not-json', { status: 200 }) }),
    (error) => error.code === 'GIGUK_INVALID_RESPONSE'
  );
  await assert.rejects(
    runGiguk({ goal: 'test', env, fetchImpl: async () => jsonResponse(200, { ok: true, output: '  ' }) }),
    (error) => error.code === 'GIGUK_INVALID_RESULT'
  );
});

test('GIGUÉK adapter rejects invalid task input before making a request', async () => {
  let called = false;
  await assert.rejects(
    runGiguk({ goal: 'test', taskType: 'shell', env, fetchImpl: async () => { called = true; } }),
    (error) => error.code === 'GIGUK_INVALID_REQUEST'
  );
  assert.equal(called, false);
});

test('GIGUÉK adapter refuses output when V044 journal commit is not confirmed', async () => {
  let calls = 0;
  await assert.rejects(runGiguk({ goal: 'Demande de test', env, fetchImpl: async () => {
    calls += 1;
    return calls === 1 ? jsonResponse(200, { ok: true, output: 'Réponse prête.' }) : jsonResponse(503, { ok: false });
  } }), (error) => error.code === 'GIGUK_JOURNAL_NOT_CONFIRMED' && error.status === 503);
  assert.equal(calls, 2);
});
