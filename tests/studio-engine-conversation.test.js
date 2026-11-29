import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudioInstruction } from '../server/studio-engine.js';

test('BAYE Studio prioritizes natural, modern conversation over rigid report templates', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Rédige une publication de lancement.' });
  assert.match(prompt, /assistant conversationnel moderne/i);
  assert.match(prompt, /pas comme un vieux rapport/i);
  assert.match(prompt, /Use headings, numbered steps and tables only when they genuinely make the answer easier to use/i);
});

test('BAYE Studio must produce the requested deliverable directly', () => {
  const prompt = buildStudioInstruction({ kind: 'Message', prompt: 'Écris un message prêt à envoyer.' });
  assert.match(prompt, /fournis-le directement et complètement/i);
  assert.match(prompt, /livre une version prête à utiliser/i);
  assert.match(prompt, /Ne remplace pas le livrable par des conseils/i);
});

test('BAYE Studio avoids unnecessary questions and generic endings', () => {
  const prompt = buildStudioInstruction({ kind: 'Plan', prompt: 'Prépare un plan.' });
  assert.match(prompt, /Ask at most one clarification question/i);
  assert.match(prompt, /Do not end every answer with a generic offer or a question/i);
});

test('BAYE Studio does not pretend to remember context that was not supplied', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Bonjour.' });
  assert.match(prompt, /Do not pretend to remember previous messages/i);
  assert.match(prompt, /verifiedContext/);
});
