import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const client = await readFile(new URL('../src/account-conversations.js', import.meta.url), 'utf8');

test('conversation component compares the current account session before loading history', () => {
  assert.match(conversation, /getAccountConversationSessionToken\(\)/);
  assert.match(conversation, /sessionTokenRef\.current!==sessionToken/);
  assert.match(conversation, /setMessages\(\[\]\)/);
  assert.match(conversation, /setActiveConversationId\(null\)/);
  assert.match(conversation, /setSavedConversations\(\[\]\)/);
});

test('session comparison is ephemeral and does not persist tokens', () => {
  assert.match(client, /export function getAccountConversationSessionToken\(\)/);
  assert.match(client, /return accountToken\(\)/);
  assert.doesNotMatch(client, /localStorage|indexedDB|document\.cookie/);
});

test('session changes are monitored while Studio or Chat remains mounted', () => {
  assert.match(conversation, /window\.setInterval\(synchronize,250\)/);
  assert.match(conversation, /baye:account-session-changed/);
  assert.match(conversation, /synchronizeSessionNow\(\)/);
  assert.match(conversation, /sessionTokenRef\.current!==sessionTokenAtSend/);
});

test('opening a saved conversation serializes against message sends', () => {
  assert.match(conversation, /historyOperationRef\.current=true/);
  assert.match(conversation, /historyOperationRef\.current\)/);
  assert.match(conversation, /finally\{\s*historyOperationRef\.current=false/);
  assert.match(conversation, /historyOperationBusy/);
});
