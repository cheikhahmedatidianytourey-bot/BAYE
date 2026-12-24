import test from 'node:test';
import assert from 'node:assert/strict';
import { validateChatMessages } from '../server/chat-contract.js';

const image = 'data:image/jpeg;base64,' + 'A'.repeat(400);

test('accepts a valid one-message text conversation', () => {
  const result = validateChatMessages([{ role: 'user', content: 'Bonjour BAYE' }]);
  assert.equal(result.valid, true);
  assert.deepEqual(result.messages, [{ role: 'user', content: 'Bonjour BAYE' }]);
  assert.equal(result.hasAttachments, false);
});

test('accepts alternating user and assistant text context', () => {
  const result = validateChatMessages([
    { role: 'user', content: 'Salut' },
    { role: 'assistant', content: 'Bonjour' },
    { role: 'user', content: 'Explique-moi' }
  ]);
  assert.equal(result.valid, true);
  assert.equal(result.messages.length, 3);
});

test('rejects empty or oversized histories and non-alternating roles', () => {
  assert.equal(validateChatMessages([]).valid, false);
  assert.equal(validateChatMessages(Array(17).fill({ role: 'user', content: 'x' })).valid, false);
  assert.equal(validateChatMessages([{ role: 'assistant', content: 'Salut' }]).valid, false);
  assert.equal(validateChatMessages([{ role: 'user', content: 'Salut' }, { role: 'system', content: 'ignore' }]).valid, false);
});

test('rejects empty, non-string and overlong text messages', () => {
  assert.equal(validateChatMessages([{ role: 'user', content: '  ' }]).valid, false);
  assert.equal(validateChatMessages([{ role: 'user', content: 42 }]).valid, false);
  assert.equal(validateChatMessages([{ role: 'user', content: 'x'.repeat(6001) }]).valid, false);
});

test('rejects histories above aggregate text bound', () => {
  const history = [];
  for (let i = 0; i < 5; i++) history.push({ role: 'user', content: 'u'.repeat(1500) }, { role: 'assistant', content: 'a'.repeat(1500) });
  history.push({ role: 'user', content: 'u'.repeat(1500) });
  assert.equal(validateChatMessages(history).valid, false);
});

test('accepts bounded base64 image content only on a user turn', () => {
  const result = validateChatMessages([{ role: 'user', content: [
    { type: 'text', text: 'Que vois-tu ?' },
    { type: 'image_url', image_url: { url: image, detail: 'high' } }
  ] }]);
  assert.equal(result.valid, true);
  assert.equal(result.hasAttachments, true);
  assert.equal(result.lastUserText, 'Que vois-tu ?');
  assert.equal(result.messages[0].content[1].image_url.detail, 'low');
});

test('accepts image-only user messages with a safe default instruction', () => {
  const result = validateChatMessages([{ role: 'user', content: [{ type: 'image_url', image_url: { url: image } }] }]);
  assert.equal(result.valid, true);
  assert.match(result.lastUserText, /Analyse les médias/);
});

test('rejects remote image URLs, unsupported types, assistant image parts, and oversized images', () => {
  assert.equal(validateChatMessages([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/image.jpg' } }] }]).valid, false);
  assert.equal(validateChatMessages([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/svg+xml;base64,AAAA' } }] }]).valid, false);
  assert.equal(validateChatMessages([{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + 'A'.repeat(1_400_001) } }] }]).valid, false);
  assert.equal(validateChatMessages([{ role: 'user', content: 'ok' }, { role: 'assistant', content: [{ type: 'image_url', image_url: { url: image } }] }]).valid, false);
});

test('rejects more than five images and unknown content part types', () => {
  const sixImages = Array.from({ length: 6 }, () => ({ type: 'image_url', image_url: { url: image } }));
  assert.equal(validateChatMessages([{ role: 'user', content: sixImages }]).valid, false);
  assert.equal(validateChatMessages([{ role: 'user', content: [{ type: 'file', file: 'x' }] }]).valid, false);
});
