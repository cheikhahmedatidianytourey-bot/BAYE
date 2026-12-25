import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStudioInstruction } from '../server/studio-engine.js';

test('BAYE shared conversation prioritizes WEMAD identity and natural tone over rigid report templates', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Rédige une publication de lancement.' });
  assert.match(prompt, /Tu es BAYE, l’intelligence artificielle conçue et développée par WEMAD/i);
  assert.match(prompt, /capable contemporary assistant in a real conversation/i);
  assert.match(prompt, /old-fashioned report/i);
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

import { buildBayeCorePrompt } from '../server/baye-core.js';

test('BAYE Agent and shared core prompts inherit the modern conversation doctrine', () => {
  const prompt = buildBayeCorePrompt('Texte');
  assert.match(prompt, /modern, capable conversational assistant/i);
  assert.match(prompt, /Answer the actual request first/i);
  assert.match(prompt, /Do not replace it with a list of services/i);
  assert.match(prompt, /Avoid dated phrases/i);
});


test('BAYE handles informal spelling and distinguishes similar named entities', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Tu est plus fort que ? Cloud' });
  assert.match(prompt, /Tolère les fautes de frappe/i);
  assert.match(prompt, /Claude, Cloud, Cloudflare et cloud computing/i);
  assert.match(prompt, /pose une seule question courte/i);
});

test('BAYE comparisons require evidence and concrete capability dimensions', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'BAYE est-il meilleur que Claude ?' });
  assert.match(prompt, /Compare ensuite des dimensions concrètes/i);
  assert.match(prompt, /Ne prétends jamais que BAYE est supérieur/i);
});


test('BAYE Studio never promotes planned or untested capabilities to operational', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Quelles fonctions sont disponibles ?' });
  assert.match(prompt, /VÉRITÉ DES CAPACITÉS — RÈGLE ABSOLUE/i);
  assert.match(prompt, /opérationnel = fonctionnement démontré par un test réel récent/i);
  assert.match(prompt, /prévu = objectif non livré/i);
  assert.match(prompt, /Ne transforme jamais « prévu »/i);
});

test('BAYE Studio does not invent multimodal, browsing, plugin or execution capabilities', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Peux-tu générer une vidéo et naviguer sur le web ?' });
  assert.match(prompt, /CAPACITÉS MULTIMODALES/i);
  assert.match(prompt, /ne prétends pas que BAYE génère des images, vidéos ou audios/i);
  assert.match(prompt, /La possibilité d’intégrer un fournisseur ne prouve/i);
});

test('BAYE Studio comparisons are concise and mark unsupported dimensions as unmeasured', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Compare BAYE à Claude.' });
  assert.match(prompt, /Ne donne aucun chiffre de vitesse, prix, qualité, version, classement ou capacité sans source explicite/i);
  assert.match(prompt, /non mesuré/i);
  assert.match(prompt, /environ 80 à 140 mots/i);
});

test('BAYE shared core enforces operational capability evidence statuses', () => {
  const prompt = buildBayeCorePrompt('Texte');
  assert.match(prompt, /CAPABILITY TRUTH IS MANDATORY/i);
  assert.match(prompt, /integrated-but-unverified/i);
  assert.match(prompt, /provider-dependent/i);
  assert.match(prompt, /Never promote planned, untested/i);
  assert.match(prompt, /Never invent competitor versions/i);
});


test('BAYE Studio never makes blanket competitor capability absence claims', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'ChatGPT et Claude peuvent-ils générer des images ou rechercher sur le web ?' });
  assert.match(prompt, /FAITS SUR LES CONCURRENTS — CONTRÔLE STRICT/i);
  assert.match(prompt, /INTERDICTION DES ABSENCES GÉNÉRALISÉES/i);
  assert.match(prompt, /non vérifié dans cette session/i);
  assert.match(prompt, /version ou le forfait/i);
});

test('BAYE Studio distinguishes foundation models, applications, plans and tools', () => {
  const prompt = buildStudioInstruction({ kind: 'Texte', prompt: 'Compare ces assistants.' });
  assert.match(prompt, /SÉPARATION MODÈLE \/ APPLICATION \/ OUTILS/i);
  assert.match(prompt, /modèle de base, à l’application/i);
});

test('BAYE shared core requires current evidence for changeable competitor facts', () => {
  const prompt = buildBayeCorePrompt('Texte');
  assert.match(prompt, /COMPETITOR FACT CHECKING/i);
  assert.match(prompt, /CURRENT SOURCES/i);
  assert.match(prompt, /NO BLANKET ABSENCE CLAIMS/i);
  assert.match(prompt, /COMPARE LIKE WITH LIKE/i);
});
