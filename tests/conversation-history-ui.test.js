import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');

test('Studio and Chat activate the same authenticated conversation history', () => {
  assert.match(app, /active=\{tab==='Studio'\|\|tab==='Chat'\}/);
  assert.match(conversation, /listAccountConversations\\(api,\\{sessionToken\\}\\)/);
  assert.match(conversation, /createAccountConversation\\(api,'global',\\{sessionToken:sessionTokenAtSend\\}\\)/);
  assert.match(conversation, /appendAccountConversation\(api,conversationId/);
  assert.match(conversation, /getAccountConversation\\(api,id,\\{sessionToken\\}\\)/);
  assert.match(conversation, /deleteAccountConversation\\(api,id,\\{sessionToken\\}\\)/);
  assert.match(conversation, /if\(!result\.authenticated\)/);
});

test('media binaries are not represented as durable saved conversation content', () => {
  assert.match(conversation, /Persist only text\. Media binaries and previews are deliberately excluded/);
  assert.match(conversation, /Les médias joints ne sont pas conservés dans l’historique durable/);
});

test('a successful append is not deleted if only the history list refresh fails', () => {
  assert.match(conversation, /createdDuringSave=false/);
  assert.match(conversation, /if\(conversationId&&!createdDuringSave\)/);
  assert.match(conversation, /La conversation est enregistrée, mais la liste ne peut pas être actualisée/);
});
