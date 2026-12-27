import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const localEngine = await readFile(new URL('../server/local-chat-engine.js', import.meta.url), 'utf8');
const core = await readFile(new URL('../server/baye-core.js', import.meta.url), 'utf8');

test('Chat and Studio share one mounted conversation component across BAYE navigation', () => {
  assert.match(app, /tab==='Studio'\|\|tab==='Chat'\?null/);
  assert.match(app, /hidden=\{tab!=='Studio'&&tab!=='Chat'\}/);
  assert.match(app, /<Conversation(?=[^>]*api=\{API\})(?=[^>]*kind=\{kind\})(?=[^>]*onKindChange=\{setKind\})(?=[^>]*active=\{tab==='Studio'\|\|tab==='Chat'\})[^>]*>/);
  assert.doesNotMatch(app, /describeChatOrigin|requestChat|const studio=<section className="futureChat">/);
});

test('the shared conversation sends its selected mode to the central chat endpoint', () => {
  assert.match(conversation, /requestChat\(api,next,\{kind,accountSessionToken:sessionTokenAtSend\}\)/);
  assert.match(conversation, /bayeConversationMode/);
  assert.match(conversation, /onKindChange\?\.\(event\.target\.value\)/);
  assert.doesNotMatch(conversation, /describeChatOrigin|message\.origin|Moteur génératif externe|fournisseur externe/i);
});

test('BAYE identity is WEMAD-first without unsupported foundation-model training claims', () => {
  assert.match(core, /artificial intelligence conceived, architected and developed by WEMAD/);
  assert.match(core, /Do not claim WEMAD trained foundation-model weights/);
});

test('local greeting and outage messaging do not volunteer inference-provider provenance', () => {
  assert.match(localEngine, /l’intelligence artificielle conçue et développée par WEMAD/);
  assert.doesNotMatch(localEngine, /Le service externe est actuellement indisponible/);
});


test('account conversation storage uses bounded paged reads', () => {
  assert.match(conversation, /getAccountConversation\(api,conversationId,\{sessionToken,limit:16,before:cursor\}\)/);
  assert.match(conversation, /historyHasMore/);
  assert.match(conversation, /historyNextBefore/);
});
