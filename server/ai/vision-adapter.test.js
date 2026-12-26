import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeCloudflareVision, CLOUDFLARE_VISION_MODEL, VisionProviderError } from './vision-adapter.js';

const env = {
  AI_VISION_ENABLED: 'true',
  AI_VISION_META_LICENSE_ACCEPTED: 'true',
  AI_VISION_FREE_TIER_CONFIRMED: 'true',
  CLOUDFLARE_ACCOUNT_ID: 'account-123',
  CLOUDFLARE_API_TOKEN: 'token-secret',
};
const image1 = 'data:image/png;base64,aGVsbG8=';
const image2 = 'data:image/jpeg;base64,aGVsbG8=';
const messages = [{
  role: 'user',
  content: [
    { type: 'text', text: 'Décris cette image.' },
    { type: 'image_url', image_url: { url: image1 } },
  ],
}];

test('Vision uses the documented Cloudflare REST image field and returns the model response', async () => {
  let request;
  const result = await analyzeCloudflareVision({
    messages,
    env,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ success: true, result: { response: 'Un objet est visible.' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });

  assert.match(request.url, new RegExp(CLOUDFLARE_VISION_MODEL.replaceAll('/', '\\/')));
  assert.equal(request.options.headers.Authorization, 'Bearer token-secret');
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.image, image1);
  assert.equal(payload.messages[0].content, 'Décris cette image.');
  assert.equal(payload.messages[0].content.some?.(part => part?.type === 'image_url'), undefined);
  assert.equal(result.piece, 'Un objet est visible.');
  assert.equal(result.model, CLOUDFLARE_VISION_MODEL);
  assert.equal(result.providerId, 'cloudflare-workers-ai');
});

test('Vision sends multiple images sequentially as one top-level image per request', async () => {
  const twoImages = [{
    role: 'user',
    content: [
      { type: 'text', text: 'Compare ces images.' },
      { type: 'image_url', image_url: { url: image1 } },
      { type: 'image_url', image_url: { url: image2 } },
    ],
  }];
  const requests = [];
  let active = 0;
  let maxActive = 0;
  const result = await analyzeCloudflareVision({
    messages: twoImages,
    env,
    fetchImpl: async (_url, options) => {
      active++;
      maxActive = Math.max(maxActive, active);
      requests.push(JSON.parse(options.body));
      await Promise.resolve();
      active--;
      return new Response(JSON.stringify({
        success: true,
        result: { response: 'Analyse ' + requests.length },
      }), { status: 200 });
    },
  });

  assert.equal(requests.length, 2);
  assert.equal(maxActive, 1);
  assert.deepEqual(requests.map(item => item.image), [image1, image2]);
  assert.ok(requests.every(item => typeof item.messages[0].content === 'string'));
  assert.equal(result.piece, 'Image 1 : Analyse 1\n\nImage 2 : Analyse 2');
});

test('Vision fails closed until explicit activation and Meta license acceptance', async () => {
  await assert.rejects(
    () => analyzeCloudflareVision({
      messages,
      env: { ...env, AI_VISION_META_LICENSE_ACCEPTED: 'false' },
      fetchImpl: async () => { throw new Error('network must not be called'); },
    }),
    { code: 'VISION_NOT_CONFIGURED' },
  );
});

test('Vision rejects malformed image data before network access', async () => {
  await assert.rejects(
    () => analyzeCloudflareVision({
      messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/image.png' } }] }],
      env,
      fetchImpl: async () => { throw new Error('network must not be called'); },
    }),
    { code: 'VISION_INVALID_IMAGE' },
  );
});

test('Vision distinguishes exhausted daily free quota from temporary capacity', async () => {
  await assert.rejects(
    () => analyzeCloudflareVision({
      messages,
      env,
      fetchImpl: async () => new Response(JSON.stringify({ success: false, errors: [{ code: 3036, message: 'daily allocation exhausted' }] }), { status: 429 }),
    }),
    error => {
      assert.ok(error instanceof VisionProviderError);
      assert.equal(error.code, 'VISION_QUOTA_EXHAUSTED');
      assert.equal(error.status, 429);
      return true;
    },
  );
  await assert.rejects(
    () => analyzeCloudflareVision({
      messages,
      env,
      fetchImpl: async () => new Response(JSON.stringify({ success: false, errors: [{ code: 3040, message: 'capacity temporarily exceeded' }] }), { status: 429 }),
    }),
    error => {
      assert.ok(error instanceof VisionProviderError);
      assert.equal(error.code, 'VISION_CAPACITY_BUSY');
      assert.equal(error.status, 503);
      return true;
    },
  );
});

test('Vision refuses license agreement and paid-plan requirements without auto-accepting or upgrading', async () => {
  await assert.rejects(
    () => analyzeCloudflareVision({
      messages,
      env,
      fetchImpl: async () => new Response(JSON.stringify({ success: false, errors: [{ code: 5016, message: 'agreement required' }] }), { status: 403 }),
    }),
    error => {
      assert.equal(error.code, 'VISION_LICENSE_REQUIRED');
      assert.match(error.publicMessage, /accepter explicitement/);
      return true;
    },
  );
  await assert.rejects(
    () => analyzeCloudflareVision({
      messages,
      env,
      fetchImpl: async () => new Response(JSON.stringify({ success: false, errors: [{ code: 5035, message: 'paid plan required' }] }), { status: 403 }),
    }),
    error => {
      assert.equal(error.code, 'VISION_PAID_PLAN_REQUIRED');
      assert.match(error.publicMessage, /ne l’activera pas/);
      return true;
    },
  );
});

test('Vision never includes provider credentials in public errors', async () => {
  await assert.rejects(
    () => analyzeCloudflareVision({
      messages,
      env,
      fetchImpl: async () => new Response('denied', { status: 403 }),
    }),
    error => {
      assert.equal(error.code, 'VISION_ACCESS_REJECTED');
      assert.equal(error.publicMessage.includes('token-secret'), false);
      return true;
    },
  );
});
