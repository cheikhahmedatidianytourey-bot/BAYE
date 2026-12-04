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

test('GIGUÉK adapter sends a server-side bearer token and a bounded task payload', async () => {
  let seen;
  const result = await runGiguk({
    goal: 'Résous ce problème',
    taskType: 'analysis',
    constraints: ['Citer les incertitudes'],
    env,
    fetchImpl: async (url, options) => {
      seen = { url, options, body: JSON.parse(options.body) };
      return jsonResponse(200, { ok: true, core: 'GIGUÉK', version: '0.1.0', engine: 'primary', output: 'Résultat vérifiable.' });
    }
  });
  assert.equal(seen.url, 'https://giguk.example.com/giguk/run');
  assert.equal(seen.options.headers.Authorization, 'Bearer ' + env.GIGUK_API_KEY);
  assert.deepEqual(seen.body, {
    goal: 'Résous ce problème',
    taskType: 'analysis',
    outputFormat: 'text',
    constraints: ['Citer les incertitudes']
  });
  assert.equal(result.output, 'Résultat vérifiable.');
  assert.equal(result.core, 'GIGUÉK');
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
