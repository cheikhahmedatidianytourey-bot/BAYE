import test from 'node:test';
import assert from 'node:assert/strict';
import {describeChatOrigin} from '../src/chat-origin.js';

test('labels deterministic local core responses without a provider',()=>{
  const origin=describeChatOrigin({provider:'baye-local-core',localExecution:{externalProviderCalled:false},kind:'calculator'});
  assert.equal(origin.tone,'local');
  assert.match(origin.label,/traitement local/);
  assert.match(origin.detail,/sans appel fournisseur/);
});

test('labels provider-unavailable fallback as continuity, not a completed answer',()=>{
  const origin=describeChatOrigin({provider:'baye-local-core',fallback:true,kind:'provider_unavailable_fallback'});
  assert.equal(origin.tone,'warning');
  assert.match(origin.label,/continuité locale/);
  assert.match(origin.detail,/Aucune réponse complexe/);
});

test('labels provider-backed responses as external',()=>{
  const origin=describeChatOrigin({provider:'primary',model:'gpt-4o-mini'});
  assert.equal(origin.tone,'external');
  assert.match(origin.detail,/primary/);
});

test('does not invent provenance when the API omits it',()=>{
  const origin=describeChatOrigin({});
  assert.equal(origin.tone,'warning');
  assert.match(origin.label,/non précisée/);
});
