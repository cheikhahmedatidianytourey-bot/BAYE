import test from 'node:test';
import assert from 'node:assert/strict';
import { requestChat } from './chat-request.js';

test('requestChat returns a valid response', async () => {
  const result = await requestChat('https://example.test', [{ role: 'user', content: 'Bonjour' }], {
    fetchImpl: async () => ({ ok: true, json: async () => ({ result: 'Bonjour !' }) })
  });
  assert.equal(result.result, 'Bonjour !');
});

test('requestChat forwards an optional selected Studio kind', async () => {
  let payload;
  await requestChat('https://example.test', [{ role: 'user', content: 'Écris un texte' }], {
    kind: 'Code',
    fetchImpl: async (_url, options) => {
      payload = JSON.parse(options.body);
      return { ok: true, json: async () => ({ result: 'Voici du code.' }) };
    }
  });
  assert.equal(payload.kind, 'Code');
  assert.equal(payload.messages[0].content, 'Écris un texte');
});

test('requestChat reports HTTP errors clearly', async () => {
  await assert.rejects(
    requestChat('https://example.test', [{ role: 'user', content: 'Bonjour' }], {
      fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({ error: 'Service indisponible' }) })
    }),
    /Service indisponible/
  );
});

test('requestChat aborts a request that exceeds its timeout', async () => {
  await assert.rejects(
    requestChat('https://example.test', [{ role: 'user', content: 'Bonjour' }], {
      timeoutMs: 15,
      fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
        options.signal.addEventListener('abort', () => {
          const error = new Error('Aborted');
          error.name = 'AbortError';
          reject(error);
        }, { once: true });
      })
    }),
    /trop de temps/
  );
});
