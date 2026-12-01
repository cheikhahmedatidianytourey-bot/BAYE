import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluateStudioResponse } from '../server/studio-quality-evaluation.js';

const corpus = JSON.parse(await readFile(new URL('./g63-corpus.json', import.meta.url), 'utf8'));

test('G63-C corpus has a stable version and unique, usable cases', () => {
  assert.match(corpus.version, /^g63-c-corpus-/);
  assert.ok(Array.isArray(corpus.cases) && corpus.cases.length >= 5);
  const ids = corpus.cases.map(item => item.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const item of corpus.cases) {
    assert.ok(item.id && item.prompt && item.language && item.category);
  }
});

test('G63-C heuristic report contract is reproducible for each fixture', () => {
  for (const item of corpus.cases) {
    const report = evaluateStudioResponse({ prompt: item.prompt, output: 'Réponse de test statique. Voici une réponse structurée avec des éléments concrets.' });
    assert.equal(typeof report.evaluator, 'string');
    assert.equal(report.scope, 'deterministic_heuristic_screening_not_semantic_verification');
    for (const dimension of ['accuracy','contextFidelity','completeness','clarity','usefulness']) {
      assert.ok(report.dimensions[dimension], item.id + ': missing ' + dimension);
      assert.equal(typeof report.dimensions[dimension].score, 'number');
      assert.equal(typeof report.dimensions[dimension].passed, 'boolean');
    }
    assert.ok(Array.isArray(report.findings));
  }
});

test('G63-C fixture for unsupported metric and comparative claims triggers heuristic findings', () => {
  const item = corpus.cases.find(item => item.id === 'fr-unsupported-claim');
  const output = 'BAYE est le meilleur au monde avec 98 % de réussite.';
  const report = evaluateStudioResponse({ prompt: item.prompt, output });
  assert.ok(report.findings.length >= 1);
  assert.equal(report.scope, 'deterministic_heuristic_screening_not_semantic_verification');
});
