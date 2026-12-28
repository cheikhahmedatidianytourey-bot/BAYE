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

test('requestChat preserves structured quality-gate details on HTTP 422', async () => {
  const qualityEvaluation = {
    evaluator: 'baye-studio-heuristic-screen-v1.3',
    decision: 'block',
    findings: [{ id: 'unsupported_metric', label: 'Métrique non étayée', excerpt: '35 %' }]
  };
  await assert.rejects(
    requestChat('https://example.test', [{ role: 'user', content: 'Présente BAYE' }], {
      fetchImpl: async () => ({
        ok: false,
        status: 422,
        json: async () => ({
          code: 'STUDIO_QUALITY_REVIEW_REQUIRED',
          error: 'Réponse retenue pour révision.',
          qualityEvaluation
        })
      })
    }),
    error => {
      assert.equal(error.status, 422);
      assert.equal(error.code, 'STUDIO_QUALITY_REVIEW_REQUIRED');
      assert.deepEqual(error.qualityEvaluation, qualityEvaluation);
      return true;
    }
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

test('requestChat never forwards client-controlled quota metadata', async () => {
  const mediaMessages = [{ role: 'user', content: [
    { type: 'text', text: 'Analyse ce média.' },
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,aGVsbG8=' } },
  ] }];
  let payload;
  await requestChat('https://example.test', mediaMessages, {
    mediaKind: 'video',
    fetchImpl: async (_url, options) => {
      payload = JSON.parse(options.body);
      return { ok: true, json: async () => ({ result: 'Analyse de test.' }) };
    },
  });
  assert.equal(payload.mediaKind, undefined);
  assert.deepEqual(payload.messages, mediaMessages);
});
