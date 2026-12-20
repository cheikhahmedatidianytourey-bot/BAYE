import test from 'node:test';
import assert from 'node:assert/strict';
import { createAcademyCompletion } from './router.js';

const request = {
  key: 'provider-key',
  endpoint: 'https://provider.example/v1/chat/completions',
  model: 'provider-model',
  messages: [
    { role: 'system', content: 'Tu es BAYE Academy.' },
    { role: 'user', content: 'Résous une équation.' }
  ],
  max_tokens: 6500,
  temperature: 0.2
};

test('Academy uses the existing provider when GIGUÉK is disabled', async () => {
  let providerCalls = 0;
  const complete = createAcademyCompletion({
    env: { BAYE_GIGUK_ENABLED: 'false' },
    callAI: async (input) => { providerCalls += 1; assert.equal(input, request); return { piece: 'Réponse fournisseur.' }; },
    callGiguk: async () => { throw new Error('must not be called'); }
  });
  const result = await complete(request);
  assert.equal(providerCalls, 1);
  assert.equal(result.piece, 'Réponse fournisseur.');
});

test('Academy routes every completion through GIGUÉK and returns the durable journal receipt when enabled', async () => {
  let received;
  const complete = createAcademyCompletion({
    env: { BAYE_GIGUK_ENABLED: 'true' },
    callAI: async () => { throw new Error('provider fallback forbidden'); },
    callGiguk: async (input) => {
      received = input;
      return { output: 'Réponse GIGUÉK.', engine: 'GIGUEK-CORE', journal: { status: 'committed', lotId: 'baye-academy', partition: 3 } };
    }
  });
  const result = await complete(request);
  assert.equal(received.module, 'academy');
  assert.equal(received.taskType, 'analysis');
  assert.equal(received.outputFormat, 'text');
  assert.match(received.goal, /Tu es BAYE Academy/);
  assert.match(received.goal, /Résous une équation/);
  assert.equal(result.piece, 'Réponse GIGUÉK.');
  assert.equal(result.providerId, 'giguk');
  assert.deepEqual(result.journal, { status: 'committed', lotId: 'baye-academy', partition: 3 });
});

test('Academy does not fall back to an external provider after a GIGUÉK failure', async () => {
  let providerCalls = 0;
  const complete = createAcademyCompletion({
    env: { BAYE_GIGUK_ENABLED: 'true' },
    callAI: async () => { providerCalls += 1; },
    callGiguk: async () => { throw Object.assign(new Error('V044 journal unavailable'), { code: 'GIGUK_JOURNAL_UNAVAILABLE', status: 503 }); }
  });
  await assert.rejects(complete(request), (error) => error.code === 'GIGUK_JOURNAL_UNAVAILABLE' && error.status === 503);
  assert.equal(providerCalls, 0);
});

test('Academy rejects an oversized combined context before calling GIGUÉK', async () => {
  let called = false;
  const complete = createAcademyCompletion({
    env: { BAYE_GIGUK_ENABLED: 'true' },
    callAI: async () => { throw new Error('provider fallback forbidden'); },
    callGiguk: async () => { called = true; }
  });
  await assert.rejects(complete({ messages: [{ role: 'user', content: 'x'.repeat(20001) }] }),
    (error) => error.code === 'GIGUK_INVALID_REQUEST' && error.status === 413);
  assert.equal(called, false);
});

test('Academy context helper clips oversized prior-stage text with an explicit marker', async () => {
  const { boundAcademyContext } = await import('./router.js');
  const bounded = boundAcademyContext('X'.repeat(12000), 2500, 'analyse préalable');
  assert.ok(bounded.length < 2600);
  assert.ok(bounded.startsWith('X'.repeat(2500)));
  assert.match(bounded, /tronqué pour respecter la limite de contexte GIGUÉK/);
  assert.equal(boundAcademyContext('court', 2500, 'test'), 'court');
});
