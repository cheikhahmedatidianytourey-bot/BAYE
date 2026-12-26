import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveChatQuotaType } from './chat-quota-type.js';

const textMessages = [{ role: 'user', content: 'Bonjour BAYE' }];
const imageMessages = [{ role: 'user', content: [
  { type: 'text', text: 'Décris ce visuel.' },
  { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,aGVsbG8=' } },
] }];

test('text-only conversations keep the text quota', () => {
  assert.equal(resolveChatQuotaType({ messages: textMessages }), 'text');
});

test('image attachments use the image quota', () => {
  assert.equal(resolveChatQuotaType({ messages: imageMessages }), 'image');
});

test('video contact sheets also use the image quota because the API receives image data', () => {
  assert.equal(resolveChatQuotaType({ messages: imageMessages }), 'image');
});

test('client-supplied mediaKind cannot change the server-selected quota', () => {
  for (const mediaKind of ['video', 'image', 'text', 'invalid']) {
    assert.equal(resolveChatQuotaType({ messages: imageMessages, mediaKind }), 'image');
  }
  assert.equal(resolveChatQuotaType({ messages: textMessages, mediaKind: 'video' }), 'text');
});

test('malformed or absent messages never claim a media quota', () => {
  assert.equal(resolveChatQuotaType({ messages: null, mediaKind: 'video' }), 'text');
  assert.equal(resolveChatQuotaType({ messages: [{ role: 'assistant', content: imageMessages[0].content }], mediaKind: 'video' }), 'text');
});
