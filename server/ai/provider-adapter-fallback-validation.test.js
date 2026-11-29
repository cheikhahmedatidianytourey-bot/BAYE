import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAIProviderChain, requestAICompletion, getAIProviderStatus } from './provider-adapter.js';

const primary = { key: 'primary-test-key', endpoint: 'https://primary.example/v1', model: 'primary-test-model' };
const fallbackEnv = {
  AI_FALLBACK_API_KEY: 'fallback-test-key',
  AI_FALLBACK_API_BASE_URL: 'https://fallback.example/v1',
  AI_FALLBACK_MODEL: 'fallback-test-model'
};
const messages = [{ role: 'user', content: 'validation' }];
const ok = (content) => ({
  ok: true,
  headers: new Headers(),
  body: new Response(JSON.stringify({ choices: [{ message: { content } }] })).body,
  json: async () => ({ choices: [{ message: { content } }] })
});

test('primary success prevents fallback network call', async () => {
  const calls = [];
  const result = await requestAICompletion({
    primary, env: fallbackEnv, messages,
    fetchImpl: async (url) => { calls.push(url); return ok('primary answer'); }
  });
  assert.equal(calls.length, 1);
  assert.equal(result.providerId, 'primary');
  assert.equal(result.model, primary.model);
  assert.equal(result.piece, 'primary answer');
});

test('fallback is not included when any required fallback setting is absent', () => {
  for (const env of [
    { AI_FALLBACK_API_KEY: fallbackEnv.AI_FALLBACK_API_KEY, AI_FALLBACK_API_BASE_URL: fallbackEnv.AI_FALLBACK_API_BASE_URL },
    { AI_FALLBACK_API_KEY: fallbackEnv.AI_FALLBACK_API_KEY, AI_FALLBACK_MODEL: fallbackEnv.AI_FALLBACK_MODEL },
    { AI_FALLBACK_API_BASE_URL: fallbackEnv.AI_FALLBACK_API_BASE_URL, AI_FALLBACK_MODEL: fallbackEnv.AI_FALLBACK_MODEL }
  ]) {
    assert.equal(buildAIProviderChain(primary, env).length, 1);
  }
});

test('fallback status is false for partial configuration and does not expose secret values', () => {
  const status = getAIProviderStatus({
    AI_API_KEY: 'primary-secret',
    AI_FALLBACK_API_KEY: 'fallback-secret',
    AI_FALLBACK_API_BASE_URL: 'https://fallback.example/v1'
  });
  assert.equal(status.primaryConfigured, true);
  assert.equal(status.fallbackConfigured, false);
  assert.equal(JSON.stringify(status).includes('fallback-secret'), false);
});

test('successful fallback identifies fallback provider and model distinctly', async () => {
  let fallbackCalled = false;
  const result = await requestAICompletion({
    primary, env: fallbackEnv, messages,
    fetchImpl: async (url) => {
      if (url.startsWith('https://primary.example')) return { ok: false, status: 502, body: null };
      fallbackCalled = true;
      return ok('fallback answer');
    }
  });
  assert.equal(fallbackCalled, true);
  assert.equal(result.providerId, 'fallback');
  assert.equal(result.model, fallbackEnv.AI_FALLBACK_MODEL);
});
