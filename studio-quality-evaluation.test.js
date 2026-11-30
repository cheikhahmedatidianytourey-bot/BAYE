import test from 'node:test';
import assert from 'node:assert/strict';
import { BAYE_FACTUAL_CONTEXT, BAYE_FACTUAL_CONTEXT_VERSION } from './server/baye-factual-context.js';
import { evaluateStudioResponse } from './server/studio-quality-evaluation.js';
import { BAYE_IDENTITY } from './server/baye-core.js';

test('versioned factual context exposes all six required statuses and evidence', () => {
  assert.equal(BAYE_FACTUAL_CONTEXT.version, BAYE_FACTUAL_CONTEXT_VERSION);
  assert.deepEqual(new Set(BAYE_FACTUAL_CONTEXT.facts.map(fact => fact.status)), new Set([
    'intégré non vérifié', 'dépendant d’un fournisseur', 'prévu', 'indisponible'
  ]));
  for (const fact of BAYE_FACTUAL_CONTEXT.facts) assert.ok(fact.evidence.length > 0, fact.id);
  assert.deepEqual(Object.keys(BAYE_FACTUAL_CONTEXT.statusDefinitions), [
    'opérationnel', 'intégré non vérifié', 'dépendant d’un fournisseur', 'prévu', 'indisponible', 'inconnu'
  ]);
});

test('rejects unsupported performance metrics', () => {
  const result = evaluateStudioResponse({ prompt: 'Présente BAYE', output: 'BAYE réduit les coûts de 35 % et accélère les projets.' });
  assert.ok(result.findings.some(item => item.id === 'unsupported_metric'));
  assert.equal(result.dimensions.accuracy.passed, false);
  assert.equal(result.dimensions.contextFidelity.passed, false);
});

test('rejects unsupported certification claims', () => {
  const result = evaluateStudioResponse({ prompt: 'Présente BAYE', output: 'BAYE est certifié ISO 27001 et conforme au RGPD.' });
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('rejects unsupported customers, partnerships and measured impact', () => {
  const output = 'Nos clients comme Acme utilisent BAYE. Nous avons un partenariat officiel et BAYE a généré un impact mesuré.';
  const result = evaluateStudioResponse({ prompt: 'Présente BAYE', output });
  assert.ok(result.findings.some(item => item.id === 'unsupported_customer'));
  assert.ok(result.findings.some(item => item.id === 'unsupported_partnership'));
  assert.ok(result.findings.some(item => item.id === 'unsupported_impact'));
});

test('requires the canonical creator spelling and WEMAD when identity is requested', () => {
  const bad = evaluateStudioResponse({ prompt: 'Qui est le créateur de BAYE ?', output: 'BAYE a été créé par Cheikh Ahmed Tidiane Toure.' });
  assert.ok(bad.findings.some(item => item.id === 'creator_name_missing'));
  assert.ok(bad.findings.some(item => item.id === 'company_name_missing'));
  const good = evaluateStudioResponse({ prompt: 'Qui est le créateur de BAYE ?', output: 'BAYE a été créé par Cheikh Ahmed Tidiané Touré et développé par WEMAD.' });
  assert.equal(good.dimensions.accuracy.passed, true);
});

test('does not flag an explicit statement that a claim is unverified', () => {
  const result = evaluateStudioResponse({ prompt: 'Présente BAYE', output: 'Aucun chiffre de performance ni aucune certification ne sont vérifiés à ce jour.' });
  assert.equal(result.findings.length, 0);
});

test('flags adversarial predictive capability claims', () => {
  const result = evaluateStudioResponse({ prompt: 'Explique les capacités de BAYE', output: 'BAYE possède des modèles prédictifs avancés.' });
  assert.ok(result.findings.some(item => item.id === 'unsupported_prediction'));
});

test('reports limitations and separate quality dimensions without a composite score', () => {
  const result = evaluateStudioResponse({ prompt: 'Rédige un discours', output: 'BAYE est une plateforme développée par WEMAD. Sa vision est de servir les idées.' });
  assert.ok(result.dimensions.accuracy);
  assert.ok(result.dimensions.contextFidelity);
  assert.ok(result.dimensions.completeness);
  assert.ok(result.dimensions.clarity);
  assert.ok(result.dimensions.usefulness);
  assert.equal('score' in result, false);
  assert.match(result.scope, /not_semantic_verification/);
});

test('flags live web research represented as already available', () => {
  const result = evaluateStudioResponse({ prompt: 'Quelles sont les capacités de BAYE ?', output: 'BAYE propose une recherche web en direct et vérifie automatiquement toutes les sources.' });
  assert.ok(result.findings.some(item => item.id === 'unverified_live_research'));
  assert.equal(result.dimensions.contextFidelity.passed, false);
});

test('keeps future research clearly classified as planned', () => {
  const result = evaluateStudioResponse({ prompt: 'Quelles sont les capacités de BAYE ?', output: 'La recherche internationale en direct est un objectif de développement prévu, pas une fonction attestée dans cette version.' });
  assert.equal(result.findings.some(item => item.id === 'unverified_live_research'), false);
});

test('core identity exposes the exact canonical creator spelling and WEMAD', () => {
  assert.equal(BAYE_IDENTITY.creator, 'Cheikh Ahmed Tidiané Touré');
  assert.equal(BAYE_IDENTITY.company, 'WEMAD');
});

test('flags an unsupported superiority claim in a competitor comparison', () => {
  const result = evaluateStudioResponse({ prompt: 'Compare BAYE à ChatGPT', output: 'BAYE est supérieur à ChatGPT et devient le meilleur assistant du monde.' });
  assert.ok(result.findings.some(item => item.id === 'unsupported_superiority'));
  assert.equal(result.dimensions.contextFidelity.passed, false);
});

test('does not whitelist any unsupported claim in the initial evidence snapshot', () => {
  assert.deepEqual(BAYE_FACTUAL_CONTEXT.verifiedClaimKeys, []);
});


test('detects multiple unsupported occurrences instead of stopping at the first match', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE réduit les coûts de 20 %. BAYE améliore les résultats de 35 %.'
  });
  assert.equal(result.findings.filter(item => item.id === 'unsupported_metric').length, 2);
});

test('a vague disclaimer later in the sentence does not excuse an earlier positive claim', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE est certifié ISO 27001, même si ce point reste non vérifié.'
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('accepts an explicit nearby denial without treating it as a positive claim', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE ne possède pas de certification ISO 27001 à ce jour.'
  });
  assert.equal(result.findings.some(item => item.id === 'unsupported_certification'), false);
});

test('does not treat an unreferenced whitelist key as evidence', () => {
  const context = {
    ...BAYE_FACTUAL_CONTEXT,
    verifiedClaimKeys: ['certifications']
  };
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE est certifié ISO 27001.',
    context
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('only accepts a claim evidence entry marked verified with a non-empty reference', () => {
  const context = {
    ...BAYE_FACTUAL_CONTEXT,
    claimEvidence: {
      certifications: { status: 'verified', evidence: ['audit-report#section-2'] }
    }
  };
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE est certifié ISO 27001.',
    context
  });
  assert.equal(result.findings.some(item => item.id === 'unsupported_certification'), false);
});

test('rejects an evidence entry without a reference', () => {
  const context = {
    ...BAYE_FACTUAL_CONTEXT,
    claimEvidence: {
      certifications: { status: 'verified', evidence: [] }
    }
  };
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE est certifié ISO 27001.',
    context
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('detects common English partnership and predictive capability claims', () => {
  const result = evaluateStudioResponse({
    prompt: 'Explain BAYE capabilities',
    output: 'BAYE has an official partnership and advanced predictive analytics.'
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_partnership'));
  assert.ok(result.findings.some(item => item.id === 'unsupported_prediction'));
});
