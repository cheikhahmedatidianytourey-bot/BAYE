import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAIProviderChain, requestAICompletion, getAIProviderStatus, AIProviderError, getAIProviderErrorResponse } from './provider-adapter.js';

const primary = { key: 'primary-secret', endpoint: 'https://primary.example/v1', model: 'primary-model' };
const fallbackEnv = { AI_FALLBACK_API_KEY: 'fallback-secret', AI_FALLBACK_API_BASE_URL: 'https://fallback.example/v1', AI_FALLBACK_MODEL: 'fallback-model' };
const messages = [{ role: 'user', content: 'test' }];
const image = 'data:image/jpeg;base64,' + 'A'.repeat(400);

function response(status, data = null, headers = {}) {
  return { ok: status >= 200 && status < 300, status,
    headers: { get: name => headers[name.toLowerCase()] ?? null },
    body: { cancel: async () => {} }, json: async () => data };
}
function success(piece = 'réponse') {
  return response(200, { choices: [{ message: { content: piece }, finish_reason: 'stop' }] });
}

test('provider chain includes fallback only when all fallback settings are explicit', () => {
  assert.equal(buildAIProviderChain(primary, { AI_FALLBACK_API_KEY: 'x' }).length, 1);
  assert.equal(buildAIProviderChain(primary, fallbackEnv).length, 2);
});

test('supports validated multimodal image messages without changing text messages', async () => {
  let posted;
  const result = await requestAICompletion({
    primary, messages: [{ role: 'user', content: [{ type: 'text', text: 'Décris cette image' }, { type: 'image_url', image_url: { url: image, detail: 'low' } }] }],
    fetchImpl: async (_url, options) => { posted = JSON.parse(options.body); return success(); }
  });
  assert.equal(result.piece, 'réponse');
  assert.equal(posted.messages[0].content[1].image_url.url, image);
});

test('rejects unsupported and oversized multimodal content before network access', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; };
  await assert.rejects(() => requestAICompletion({
    primary, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/x.jpg' } }] }], fetchImpl
  }), /message format/);
  await assert.rejects(() => requestAICompletion({
    primary, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + 'A'.repeat(1_400_001) } }] }], fetchImpl
  }), /message format/);
  assert.equal(calls, 0);
});

test('uses explicitly configured fallback after a provider 503', async () => {
  const calls = [];
  const result = await requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async url => { calls.push(url); return url.startsWith('https://primary.example') ? response(503) : success('fallback response'); }
  });
  assert.deepEqual(calls, ['https://primary.example/v1/chat/completions', 'https://fallback.example/v1/chat/completions']);
  assert.equal(result.providerId, 'fallback');
  assert.equal(result.piece, 'fallback response');
});

test('uses explicitly configured fallback after 429 and exposes Retry-After', async () => {
  const calls = [];
  const result = await requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async url => { calls.push(url); return url.startsWith('https://primary.example') ? response(429, null, { 'retry-after': '3' }) : success('fallback response'); }
  });
  assert.equal(calls.length, 2);
  assert.equal(result.providerId, 'fallback');
});

test('does not fail over after authentication errors', async () => {
  let calls = 0;
  await assert.rejects(() => requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async () => { calls++; return response(401); }
  }), error => error instanceof AIProviderError && error.code === 'AI_PROVIDER_AUTH_FAILED' && error.status === 401 && error.attempts.length === 1);
  assert.equal(calls, 1);
});

test('does not fail over after invalid request errors', async () => {
  let calls = 0;
  await assert.rejects(() => requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async () => { calls++; return response(400); }
  }), error => error.code === 'AI_PROVIDER_REQUEST_REJECTED' && error.status === 400);
  assert.equal(calls, 1);
});

test('does not retry or fail over after timeout because completion may already have been billed', async () => {
  let calls = 0;
  await assert.rejects(() => requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async () => { calls++; const error = new Error('timeout'); error.name = 'TimeoutError'; throw error; }
  }), error => error.code === 'AI_PROVIDER_TIMEOUT' && error.attempts[0].code === 'timeout_ambiguous');
  assert.equal(calls, 1);
});

test('does not retry or fail over after an ambiguous network failure', async () => {
  let calls = 0;
  await assert.rejects(() => requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async () => { calls++; throw new Error('socket reset'); }
  }), error => error.code === 'AI_PROVIDER_NETWORK_ERROR' && error.attempts[0].code === 'network_error_ambiguous');
  assert.equal(calls, 1);
});

test('does not issue a second billable call after an empty provider response', async () => {
  let calls = 0;
  await assert.rejects(() => requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async () => { calls++; return response(200, { choices: [{ message: { content: '   ' } }] }); }
  }), error => error.code === 'AI_PROVIDER_EMPTY_RESPONSE');
  assert.equal(calls, 1);
});

test('does not issue a second billable call after malformed provider JSON', async () => {
  let calls = 0;
  await assert.rejects(() => requestAICompletion({ primary, env: fallbackEnv, messages,
    fetchImpl: async () => { calls++; return { ...response(200), json: async () => { throw new Error('malformed'); } }; }
  }), error => error.code === 'AI_PROVIDER_INVALID_RESPONSE');
  assert.equal(calls, 1);
});

test('provider failure metadata never includes credentials or raw provider payloads', async () => {
  await assert.rejects(() => requestAICompletion({ primary, env: {}, messages, fetchImpl: async () => response(401) }),
    error => { assert.equal(error.code, 'AI_PROVIDER_AUTH_FAILED'); assert.equal(JSON.stringify(error).includes('primary-secret'), false); assert.equal(error.message.includes('primary-secret'), false); return true; });
});

test('provider status exposes configuration booleans but no secrets', () => {
  const status = getAIProviderStatus({ AI_API_KEY: 'secret', ...fallbackEnv });
  assert.equal(status.primaryConfigured, true);
  assert.equal(status.fallbackConfigured, true);
  assert.equal(JSON.stringify(status).includes('secret'), false);
});

test('rejects invalid request payloads before network access', async () => {
  let calls = 0; const fetchImpl = async () => { calls++; };
  await assert.rejects(() => requestAICompletion({ primary, messages: [], fetchImpl }), /messages/);
  await assert.rejects(() => requestAICompletion({ primary, messages, max_tokens: 0, fetchImpl }), /max_tokens/);
  await assert.rejects(() => requestAICompletion({ primary, messages, temperature: 3, fetchImpl }), /temperature/);
  await assert.rejects(() => requestAICompletion({ primary, messages, timeoutMs: 500, fetchImpl }), /timeout/);
  assert.equal(calls, 0);
});

test('rejects non-HTTPS or credential-bearing provider endpoints before network access', async () => {
  let calls = 0;
  for (const endpoint of ['http://provider.example/v1', 'https://user:pass@provider.example/v1']) {
    await assert.rejects(() => requestAICompletion({ primary: { key: 'k', endpoint, model: 'm' }, env: {}, messages, fetchImpl: async () => { calls++; } }), /HTTPS URL/);
  }
  assert.equal(calls, 0);
});

test('fails clearly when no provider is configured', async () => {
  await assert.rejects(() => requestAICompletion({ primary: null, env: {}, messages }), error => error.code === 'AI_PROVIDER_NOT_CONFIGURED');
});

test('maps provider errors to safe client responses and preserves Retry-After', async () => {
  await assert.rejects(() => requestAICompletion({ primary, env: {}, messages, fetchImpl: async () => response(429, null, { 'retry-after': '3' }) }),
    error => { const mapped = getAIProviderErrorResponse(error); assert.equal(mapped.status, 429); assert.equal(mapped.retryAfterSeconds, 3); assert.equal(mapped.body.code, 'AI_PROVIDER_RATE_LIMITED'); assert.equal(mapped.body.retry_after_seconds, 3); assert.equal(JSON.stringify(mapped).includes('primary-secret'), false); return true; });
});

test('unknown errors are not converted into provider-specific client responses', () => {
  assert.equal(getAIProviderErrorResponse(new Error('unrelated')), null);
});
