import test from 'node:test';
import assert from 'node:assert/strict';
import { isImageGenerationReady } from './media-availability.js';

test('image generation is enabled only after a positive provider readiness response', () => {
  assert.equal(isImageGenerationReady({
    media: { image: { configured: true } }
  }), true);
});

test('image generation stays disabled while capabilities are loading or unavailable', () => {
  assert.equal(isImageGenerationReady(null), false);
  assert.equal(isImageGenerationReady({}), false);
  assert.equal(isImageGenerationReady({ unavailable: true, media: { image: { configured: true } } }), false);
});

test('image generation stays disabled when Cloudflare credentials are not configured', () => {
  assert.equal(isImageGenerationReady({
    media: { image: { configured: false } }
  }), false);
});
