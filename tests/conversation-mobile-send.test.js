import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');

test('Conversation protects mobile send from duplicate taps synchronously', () => {
  assert.match(source, /const sendingRef=useRef\(false\)/);
  assert.match(source, /if\(\(!content&&!attachments\.length\)\|\|busy\|\|sendingRef\.current(?:\|\|historyOperationRef\.current)?\)return;/);
  assert.match(source, /sendingRef\.current=true;/);
  assert.doesNotMatch(source, /while\s*\(history\[0\]/);
  assert.match(source, /buildConversationHistory\(messages\)/);
  assert.match(source, /finally\{sendingRef\.current=false;setBusy\(false\);\}/);
});

test('Conversation uses non-animated scrolling and an explicit non-submit send button', () => {
  assert.match(source, /scrollIntoView\(\{behavior:'auto',block:'end'\}\)/);
  assert.match(source, /<button type="button" className="sendButton"/);
});
