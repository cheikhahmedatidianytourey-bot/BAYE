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


test('prépare une image avec export canvas asynchrone sans appeler toDataURL', async () => {
  const previousDocument = globalThis.document;
  const previousCreateImageBitmap = globalThis.createImageBitmap;
  let asyncExportCalled = false;
  let syncExportCalled = false;
  globalThis.document = {
    createElement(name) {
      assert.equal(name, 'canvas');
      return {
        width: 0,
        height: 0,
        getContext() {
          return { drawImage() {} };
        },
        toBlob(callback, type) {
          asyncExportCalled = true;
          assert.equal(type, 'image/jpeg');
          callback(new Blob([new Uint8Array([1, 2, 3])], { type }));
        },
        toDataURL() {
          syncExportCalled = true;
          throw new Error('toDataURL ne doit pas être utilisé');
        }
      };
    }
  };
  globalThis.createImageBitmap = async () => ({
    width: 640,
    height: 480,
    close() {}
  });
  try {
    const result = await prepareChatMediaFile({
      type: 'image/jpeg',
      size: 1024,
      name: 'mobile.jpg'
    });
    assert.equal(result.kind, 'image');
    assert.equal(result.frames.length, 1);
    assert.match(result.preview, /^data:image\/jpeg;base64,/);
    assert.equal(asyncExportCalled, true);
    assert.equal(syncExportCalled, false);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousCreateImageBitmap === undefined) delete globalThis.createImageBitmap;
    else globalThis.createImageBitmap = previousCreateImageBitmap;
  }
});
