import test from 'node:test';
import assert from 'node:assert/strict';
import { AIProviderError, requestAICompletion } from './provider-adapter.js';

const primary = { key: 'primary-test-key', endpoint: 'https://primary.example/v1', model: 'primary-test-model' };
const names = ['AI_FALLBACK_API_KEY','AI_FALLBACK_API_BASE_URL','AI_FALLBACK_MODEL'];
const original = Object.fromEntries(names.map(name => [name, process.env[name]]));

function restoreEnv() {
  for (const name of names) {
    if (original[name] === undefined) delete process.env[name];
    else process.env[name] = original[name];
  }
}

test('runtime default environment enables explicit fallback without passing env separately', async () => {
  process.env.AI_FALLBACK_API_KEY = 'runtime-fallback-test-key';
  process.env.AI_FALLBACK_API_BASE_URL = 'https://fallback.example/v1';
  process.env.AI_FALLBACK_MODEL = 'runtime-fallback-model';
  const calls = [];
  try {
    const result = await requestAICompletion({
      primary,
      messages: [{ role: 'user', content: 'runtime integration test' }],
      fetchImpl: async url => {
        calls.push(url);
        if (url.startsWith('https://primary.example')) return { ok: false, status: 503, body: null };
        return {
          ok: true,
          headers: new Headers(),
          body: new Response(JSON.stringify({ choices: [{ message: { content: 'fallback works' } }]})).body
        };
      }
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[1], 'https://fallback.example/v1/chat/completions');
    assert.equal(result.providerId, 'fallback');
    assert.equal(result.model, 'runtime-fallback-model');
    assert.equal(result.piece, 'fallback works');
  } finally {
    restoreEnv();
  }
});

test('runtime default environment keeps fallback disabled when incomplete', async () => {
  process.env.AI_FALLBACK_API_KEY = 'runtime-fallback-test-key';
  process.env.AI_FALLBACK_API_BASE_URL = 'https://fallback.example/v1';
  delete process.env.AI_FALLBACK_MODEL;
  let calls = 0;
  try {
    await assert.rejects(() => requestAICompletion({
      primary,
      messages: [{ role: 'user', content: 'runtime integration test' }],
      fetchImpl: async () => { calls++; return { ok: false, status: 503 }; }
    }), error => error instanceof AIProviderError && error.code === 'AI_PROVIDER_UNAVAILABLE' && error.status === 503);
    assert.equal(calls, 1);
  } finally {
    restoreEnv();
  }
});
