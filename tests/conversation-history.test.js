import test from 'node:test';
import assert from 'node:assert/strict';
import {buildConversationHistory} from '../src/conversation-history.js';

test('empty history returns immediately without looping',()=>{
  assert.deepEqual(buildConversationHistory([]),[]);
});

test('missing, null, and assistant-only histories fail closed to an empty history',()=>{
  assert.deepEqual(buildConversationHistory(null),[]);
  assert.deepEqual(buildConversationHistory(undefined),[]);
  assert.deepEqual(buildConversationHistory([{role:'assistant',content:'Hello'}]),[]);
});

test('malformed entries and unsupported roles are discarded safely',()=>{
  assert.deepEqual(buildConversationHistory([
    null,
    {role:'system',content:'unsupported'},
    {role:'user',content:'keep'},
    undefined,
    {role:'assistant',content:'reply'}
  ]),[
    {role:'user',content:'keep'},
    {role:'assistant',content:'reply'}
  ]);
});

test('history starts at its first user message and excludes a trailing failed user turn',()=>{
  const history=[
    {role:'assistant',content:'orphan'},
    {role:'user',content:'first'},
    {role:'assistant',content:'reply'},
    {role:'user',content:'failed retry'}
  ];
  assert.deepEqual(buildConversationHistory(history),[
    {role:'user',content:'first'},
    {role:'assistant',content:'reply'}
  ]);
});

test('history is bounded to the latest fourteen messages before normalization',()=>{
  const history=Array.from({length:20},(_,index)=>({
    role:index===0?'assistant':'user',
    content:String(index)
  }));
  assert.equal(buildConversationHistory(history).length,13);
  assert.equal(buildConversationHistory(history)[0].content,'6');
});
