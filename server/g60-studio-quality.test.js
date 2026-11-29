import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudioInstruction } from './studio-engine.js';

test('G60: answers should be intent-first, natural and avoid filler',()=>{
  const prompt=buildStudioInstruction({kind:'Message',prompt:'Write a message'});
  assert.match(prompt,/Start with the useful answer/i);
  assert.match(prompt,/natural transitions/i);
  assert.match(prompt,/Do not end every answer with a generic offer/i);
});

test('G60: presentation should adapt and avoid unnecessary rigid formats',()=>{
  const prompt=buildStudioInstruction({kind:'Plan',prompt:'Plan'});
  assert.match(prompt,/Use headings, numbered steps and tables only when they genuinely make the answer easier/i);
  assert.match(prompt,/Choisis un format adapté/i);
});

test('G60: uncertainty, facts and claims must be handled transparently',()=>{
  const prompt=buildStudioInstruction({kind:'Texte',prompt:'Current facts'});
  assert.match(prompt,/non vérifié/i);
  assert.match(prompt,/Never invent facts.*citations/i);
  assert.match(prompt,/Distinguish verified facts, inference, estimates, opinions and recommendations/i);
});

test('G60: ambiguous input may be interpreted carefully without unnecessary corrections',()=>{
  const prompt=buildStudioInstruction({kind:'Conversation',prompt:'oral typo'});
  assert.match(prompt,/Tolère les fautes de frappe/i);
  assert.match(prompt,/pose une seule question courte/i);
});

test('G60: requested deliverables must be provided directly',()=>{
  const prompt=buildStudioInstruction({kind:'Code',prompt:'Write code'});
  assert.match(prompt,/produce that deliverable directly and completely/i);
  assert.match(prompt,/produce that deliverable directly and completely/i);
});

test('G60: truth must outrank fluency; prohibit fabrication and false certainty',()=>{
  const prompt=buildStudioInstruction({kind:'Texte',prompt:'Factual question'});
  assert.match(prompt,/TRUTH BEFORE FLUENCY/i);
  assert.match(prompt,/Never invent facts/i);
  assert.match(prompt,/calibrated uncertainty/i);
  assert.match(prompt,/Never claim to have checked a source/i);
  assert.match(prompt,/When sources conflict, disclose the conflict/i);
});
