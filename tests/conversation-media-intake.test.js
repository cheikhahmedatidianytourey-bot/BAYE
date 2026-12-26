import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const mediaHelper = await readFile(new URL('../src/chat-media.js', import.meta.url), 'utf8');
const chatContract = await readFile(new URL('../server/chat-contract.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');

test('conversation retains image previews and submits sampled video frames as multimodal content', () => {
  assert.match(conversation, /apiContent:userContent/);
  assert.match(conversation, /type:'image_url'/);
  assert.match(conversation, /chatMediaPreviews/);
  assert.match(mediaHelper, /videoFrames: 4|videoFrames/);
  assert.match(mediaHelper, /CHAT_MEDIA_LIMITS\.videoFrames/);
});

test('backend accepts only bounded image data URLs and requires explicit vision opt-in', () => {
  assert.match(chatContract, /data:image/);
  assert.match(chatContract, /MAX_IMAGES_PER_MESSAGE = 5/);
  assert.match(index, /checked\.hasAttachments&&!visionStatus\.configured/);
  assert.match(index, /getVisionCapabilityStatus/);
  assert.ok(index.includes("req.path.startsWith('/api/owner/')?'64kb':'20kb'"), 'OWNER WebAuthn payloads need a bounded 64kb JSON limit');
  assert.ok(index.includes("req.path==='/api/chat'?'8mb'"), 'chat keeps its dedicated 8mb payload limit');
});

test('Global media composer discloses vision readiness and does not resend old binary payloads', () => {
  assert.match(conversation, /visionConfigured=false/);
  assert.match(conversation, /visionStatusKnown=false/);
  assert.match(conversation, /Do not resend previously attached binary data URLs/);
  assert.match(conversation, /message\.role==='user'&&Array\.isArray\(messageContent\)\?message\.content:messageContent/);
});

test('video intake discloses frame sampling and does not claim audio understanding', () => {
  assert.match(conversation, /quatre images maximum/);
  assert.match(conversation, /audio n’est pas analysé/);
});
