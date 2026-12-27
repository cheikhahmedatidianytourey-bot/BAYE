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
  assert.match(index, /req\.path==='\/api\/chat'\?'8mb'/);
  assert.match(index, /req\.path\.startsWith\('\/api\/conversations'\)\?'256kb':'20kb'/);
});

test('Global media composer discloses vision readiness and does not resend old binary payloads', () => {
  assert.match(conversation, /visionConfigured=false/);
  assert.match(conversation, /visionStatusKnown=false/);
  assert.match(conversation, /Do not resend previously attached binary data URLs/);
  assert.match(conversation, /message\.role==='user'&&Array\.isArray\(messageContent\)\?message\.content:messageContent/);
});

test('video intake discloses frame sampling and does not claim audio understanding', () => {
  assert.match(mediaHelper, /videoFrames: 4/);
  assert.match(mediaHelper, /maxFramesPerMessage: 5/);
  assert.match(chatContract, /MAX_IMAGES_PER_MESSAGE = 5/);
  assert.match(conversation, /au maximum cinq images ou images extraites de vidéo par message/);
  assert.match(conversation, /audio n’est pas analysé/);
});

test('Vision analysis is routed to its isolated Cloudflare adapter, not the text model',()=>{
  assert.ok(index.includes('analyzeCloudflareVision({messages:requestMessages})'));
  assert.ok(index.includes('const response=checked.hasAttachments'));
  assert.ok(index.includes('VisionProviderError'));
});


test('Multiple visual frames are combined locally into one Cloudflare image request', () => {
  assert.match(mediaHelper, /export async function combineChatMediaFrames/);
  assert.match(mediaHelper, /VISUEL /);
  assert.match(conversation, /await combineChatMediaFrames\(mediaFrames\)/);
  assert.match(conversation, /type:'image_url',image_url:\{url:visionImage/);
  assert.match(index, /analyzeCloudflareVision\(\{messages:requestMessages\}\)/);
});
