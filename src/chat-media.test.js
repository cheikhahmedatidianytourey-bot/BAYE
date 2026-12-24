import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_MEDIA_LIMITS, prepareChatMediaFile } from './chat-media.js';

test('exposes bounded image and video intake limits', () => {
  assert.equal(CHAT_MEDIA_LIMITS.videoFrames, 4);
  assert.equal(CHAT_MEDIA_LIMITS.maxFramesPerMessage, 5);
  assert.equal(CHAT_MEDIA_LIMITS.videoDurationSeconds, 90);
  assert.ok(CHAT_MEDIA_LIMITS.imageBytes > 0);
});

test('rejects invalid and unsupported files before browser decoding', async () => {
  await assert.rejects(() => prepareChatMediaFile(null), /Fichier invalide/);
  await assert.rejects(() => prepareChatMediaFile({ type: 'application/pdf', size: 100, name: 'x.pdf' }), /Format non pris en charge/);
  await assert.rejects(() => prepareChatMediaFile({ type: 'image/gif', size: 100, name: 'x.gif' }), /Format image non pris en charge/);
});

test('rejects oversized image or video before touching browser APIs', async () => {
  await assert.rejects(() => prepareChatMediaFile({ type: 'image/jpeg', size: CHAT_MEDIA_LIMITS.imageBytes + 1 }), /maximum 10 Mo/);
  await assert.rejects(() => prepareChatMediaFile({ type: 'video/mp4', size: CHAT_MEDIA_LIMITS.videoBytes + 1 }), /maximum 20 Mo/);
});
