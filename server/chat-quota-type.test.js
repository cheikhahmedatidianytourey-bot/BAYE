import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveChatQuotaType } from './chat-quota-type.js';

const textMessages = [{ role: 'user', content: 'Bonjour BAYE' }];
const imageMessages = [{ role: 'user', content: [
  { type: 'text', text: 'Décris cette image.' },
  { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,aGVsbG8=' } },
] }];

test('text-only conversations keep the text quota', () => {
  assert.equal(resolveChatQuotaType({ messages: textMessages }), 'text');
  assert.equal(resolveChatQuotaType({ messages: imageMessages, mediaKind: 'text' }), 'image');
});

test('image attachments use the image quota, including legacy clients without mediaKind', () => {
  assert.equal(resolveChatQuotaType({ messages: imageMessages }), 'image');
  assert.equal(resolveChatQuotaType({ messages: imageMessages, mediaKind: 'image' }), 'image');
});

test('video-derived frames use the video quota when the client declares video input', () => {
  assert.equal(resolveChatQuotaType({ messages: imageMessages, mediaKind: 'video' }), 'video');
});

test('malformed or absent messages never claim a media quota', () => {
  assert.equal(resolveChatQuotaType({ messages: null, mediaKind: 'video' }), 'text');
  assert.equal(resolveChatQuotaType({ messages: [{ role: 'assistant', content: imageMessages[0].content }], mediaKind: 'video' }), 'text');
});
