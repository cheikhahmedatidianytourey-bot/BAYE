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

test('requestChat forwards image and video quota metadata without changing text requests', async () => {
  const mediaMessages = [{ role: 'user', content: [
    { type: 'text', text: 'Analyse ce média.' },
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,aGVsbG8=' } },
  ] }];
  for (const mediaKind of ['image', 'video']) {
    let payload;
    await requestChat('https://example.test', mediaMessages, {
      mediaKind,
      fetchImpl: async (_url, options) => {
        payload = JSON.parse(options.body);
        return { ok: true, json: async () => ({ result: 'Analyse de test.' }) };
      },
    });
    assert.equal(payload.mediaKind, mediaKind);
  }

  let textPayload;
  await requestChat('https://example.test', [{ role: 'user', content: 'Bonjour' }], {
    fetchImpl: async (_url, options) => {
      textPayload = JSON.parse(options.body);
      return { ok: true, json: async () => ({ result: 'Bonjour.' }) };
    },
  });
  assert.equal(Object.hasOwn(textPayload, 'mediaKind'), false);
});
