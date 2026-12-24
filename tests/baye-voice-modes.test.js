import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const app=readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');
const conversation=readFileSync(new URL('../src/Conversation.jsx',import.meta.url),'utf8');
const styles=readFileSync(new URL('../src/style.css',import.meta.url),'utf8');

test('Studio exposes the three explicit BAYE Voice modes',()=>{
  for(const mode of ['text','hybrid','voice']){
    assert.match(app,new RegExp("voiceMode==='"+mode+"'"));
  }
  assert.match(app,/aria-label="Mode vocal"/);
  assert.match(app,/aria-pressed=\{voiceMode==='voice'\}/);
});

test('Conversation exposes the same three explicit BAYE Voice modes',()=>{
  for(const mode of ['text','hybrid','voice']){
    assert.match(conversation,new RegExp("voiceMode==='"+mode+"'"));
  }
  assert.match(conversation,/aria-label="Mode vocal"/);
  assert.match(conversation,/voiceMode!=='text'\)speakText/);
});

test('Voice preference persists safely and text remains the default',()=>{
  assert.match(app,/localStorage\.getItem\('baye\.voiceMode'\)\|\|'text'/);
  assert.match(conversation,/localStorage\.getItem\('baye\.voiceMode'\)\|\|'text'/);
  assert.match(app,/localStorage\.setItem\('baye\.voiceMode',voiceMode\)/);
  assert.match(conversation,/localStorage\.setItem\('baye\.voiceMode',voiceMode\)/);
});

test('Voice-only presentation keeps message text visually hidden without deleting it',()=>{
  assert.match(styles,/\.voiceMode-voice \.chatContent/);
  assert.match(styles,/\.voiceMode-voice \.messageBody>div:first-of-type/);
  assert.match(conversation,/message\.content/);
  assert.match(app,/m\.content/);
});

test('Voice controls remain responsive on small screens and respect reduced motion',()=>{
  assert.match(styles,/@media\(max-width:620px\)/);
  assert.match(styles,/@media\(prefers-reduced-motion:no-preference\)/);
});
