import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const request = await readFile(new URL('../src/chat-request.js', import.meta.url), 'utf8');
const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');

test('five Outils shortcuts pass the chosen kind into the shared conversation', () => {
  assert.match(app, /const kinds=\['Texte','Idée de projet','Plan','Code','Message'\]/);
  assert.match(app, /onClick=\{\(\)=>openStudio\(k\)\}/);
  assert.match(app, /<Conversation(?=[^>]*api=\{API\})(?=[^>]*kind=\{kind\})(?=[^>]*onKindChange=\{setKind\})[^>]*>/);
  assert.match(conversation, /requestChat\\(api,next,\\{kind,accountSessionToken:sessionTokenAtSend\\}\\)/);
  assert.match(conversation, /id="bayeConversationMode"/);
  assert.match(conversation, /value=\{kind\}/);
});

test('chat transport includes an optional kind without changing default Global chat', () => {
  assert.match(request, /kind = null/);
  assert.match(request, /if \(typeof kind === 'string' && kind\.trim\(\)\) payload\.kind = kind/);
  assert.match(request, /JSON\.stringify\(payload\)/);
});

test('server validates allowed kinds and uses the selected kind for domain routing', () => {
  assert.match(server, /allowedChatKinds=\['Conversation','Texte','Idée de projet','Plan','Code','Message'\]/);
  assert.match(server, /requestedKind=req\.body\?\.kind===undefined\?'Conversation':req\.body\.kind/);
  assert.match(server, /buildDomainSystemPrompt\(requestedKind,userPrompt\)/);
  assert.match(server, /buildStudioInstruction\(\{kind:requestedKind/);
});
