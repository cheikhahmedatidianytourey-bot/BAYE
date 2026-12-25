import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudioInstruction } from './studio-engine.js';

test('Studio instructions demand evidence and distinguish capability from aspiration',()=>{
  const prompt=buildStudioInstruction({kind:'Idée de projet',prompt:'Improve BAYE',context:{configuredAIProvider:true}});
  assert.match(prompt,/non vérifié/i);
  assert.match(prompt,/capacités attestées/i);
  assert.match(prompt,/propositions/i);
  assert.match(prompt,/configuredAIProvider/);
});
test('Studio context cannot claim external execution or live inspection',()=>{
  const prompt=buildStudioInstruction({kind:'Code'});
  assert.match(prompt,/Module execution, live retrieval, code execution and consequential external actions are available only when the corresponding BAYE capability is explicitly integrated, active and invoked/);
  assert.match(prompt,/ne prétends pas exécuter/i);
});
test('Studio safely bounds request type in context',()=>{
  const prompt=buildStudioInstruction({kind:'x'.repeat(500),context:{}});
  assert.match(prompt,/requestType/);
  assert.ok(prompt.includes('"requestType":"'+'x'.repeat(80)+'"'));
  assert.ok(!prompt.includes('"requestType":"'+'x'.repeat(81)+'"'));
});
