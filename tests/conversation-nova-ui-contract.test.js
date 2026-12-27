import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const styles = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');

test('BAYE INFINITY renders the rebuilt immersive conversation experience', () => {
  assert.match(conversation, /conversationWorkspace futureConversation infinityExperience/);
  assert.match(conversation, /infinityHeader/);
  assert.match(conversation, /infinityStage/);
  assert.match(conversation, /infinityWelcome/);
  assert.match(conversation, /infinityComposer/);
  assert.match(conversation, /infinityPreferences/);
  assert.doesNotMatch(conversation, /conversationHero futureHero/);
  assert.match(styles, /BAYE INFINITY — experience redesign, not a cosmetic reskin/);
  assert.match(styles, /infinityWelcomeOrb/);
  assert.match(styles, /infinitySuggestions/);
});

test('BAYE NOVA keeps Chat and Studio on the same shared conversation component', () => {
  assert.match(app, /tab==='Studio'\|\|tab==='Chat'\?null/);
  assert.match(app, /<Conversation(?=[^>]*api=\{API\})(?=[^>]*kind=\{kind\})(?=[^>]*onKindChange=\{setKind\})(?=[^>]*active=\{tab==='Studio'\|\|tab==='Chat'\})[^>]*>/);
  assert.match(conversation, /requestChat\(api,next,\{kind,accountSessionToken:sessionTokenAtSend\}\)/);
});

test('BAYE NOVA preserves media, voice and mode integrations', () => {
  assert.match(conversation, /prepareChatMediaFile/);
  assert.match(conversation, /startVoice\(\)/);
  assert.match(conversation, /bayeConversationMode/);
  assert.match(conversation, /onOpenModule\?\./);
});

test('starting a new discussion protects pending work and cannot interrupt an active response', () => {
  assert.match(conversation, /function startNewConversation\(\)/);
  assert.match(conversation, /if\(busy\|\|sendingRef\.current(?:\|\|historyOperationRef\.current)?\)return/);
  assert.match(conversation, /setAttachments\(\[\]\)/);
  assert.match(conversation, /onClick=\{startNewConversation\} disabled=\{busy\|\|historyOperationBusy\}/);
  assert.ok(conversation.includes('Commencer une nouvelle discussion ? Les messages, le brouillon et les médias en attente seront effacés.'));
  assert.match(conversation, /Exporte d’abord les messages si tu souhaites les conserver/);
});

test('conversation controls cannot mutate pending media or draft during submission', () => {
  assert.match(conversation, /<BayePlusMenu disabled=\{busy\|\|historyOperationBusy\}/);
  assert.match(conversation, /<textarea disabled=\{busy\|\|historyOperationBusy\} value=\{draft\}/);
  assert.match(conversation, /className=\{'voiceButton '[\s\S]*disabled=\{busy\|\|historyOperationBusy\}/);
  assert.match(conversation, /disabled=\{busy\} aria-label="Retirer le média"/);
  assert.match(conversation, /aria-busy=\{busy\|\|historyOperationBusy\}/);
});

test('BAYE NOVA adapts to mobile viewports and reduced-motion preferences', () => {
  assert.match(styles, /@media\(max-width:740px\)/);
  assert.match(styles, /@media\(max-width:380px\)/);
  assert.match(styles, /@media\(prefers-reduced-motion:reduce\)/);
});

test('sending the first message with empty history cannot enter a non-terminating trim loop', () => {
  assert.match(conversation, /buildConversationHistory\(messages\)/);
  assert.match(conversation, /import \{buildConversationHistory\} from '\.\/conversation-history\.js';/);
  assert.doesNotMatch(conversation, /while\s*\(\s*history/);
});

test('send preparation failures are covered by the same finally that releases the send lock', () => {
  const sendStart = conversation.indexOf('async function send()');
  const sendEnd = conversation.indexOf('\n  async function pickMedia', sendStart);
  const send = conversation.slice(sendStart, sendEnd);
  assert.ok(send.indexOf('setBusy(true)') < send.indexOf('try{'));
  assert.ok(send.indexOf('try{') < send.indexOf('recognitionRef.current?.stop?.()'));
  assert.match(send, /finally\{sendingRef\.current=false;setBusy\(false\);\}/);
  assert.match(send, /catch\(err\)\{[\s\S]*setDraft\(content\);[\s\S]*setAttachments\(selectedAttachments\)/);
});

test('a failed send restores the prior transcript before allowing a retry', () => {
  const sendStart = conversation.indexOf('async function send()');
  const sendEnd = conversation.indexOf('\n  async function pickMedia', sendStart);
  const send = conversation.slice(sendStart, sendEnd);
  assert.match(send, /const previousMessages=messages/);
  assert.match(send, /catch\(err\)\{[\s\S]*setMessages\(previousMessages\)/);
  assert.ok(send.indexOf('setMessages(previousMessages)') < send.indexOf('setDraft(content)'));
});


test('BAYE conversation history exposes older-message pagination without discarding loaded messages', () => {
  assert.match(conversation, /historyHasMore/);
  assert.match(conversation, /historyNextBefore/);
  assert.match(conversation, /loadOlderConversationMessages/);
  assert.match(conversation, /setMessages\(current=>\[\.\.\.older,\.\.\.current\]\.slice\(-500\)\)/);
  assert.match(conversation, /infinityLoadOlder/);
});
