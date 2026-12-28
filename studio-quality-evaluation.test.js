import test from 'node:test';
import assert from 'node:assert/strict';
import { BAYE_FACTUAL_CONTEXT, BAYE_FACTUAL_CONTEXT_VERSION } from './server/baye-factual-context.js';
import { evaluateStudioResponse, isStudioResponsePublishable } from './server/studio-quality-evaluation.js';
import { BAYE_IDENTITY } from './server/baye-core.js';
import { getReviewedEvidenceRegistryStatus, hasReviewedEvidence } from './server/studio-evidence-registry.js';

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

test('reviewed evidence registry starts empty and fails closed', () => {
  const status = getReviewedEvidenceRegistryStatus();
  assert.equal(status.failClosed, true);
  assert.deepEqual(status.approvedClaimKeys, []);
  assert.equal(hasReviewedEvidence('certifications'), false);
  assert.equal(status.trustModel, 'reviewed_code_allowlist_not_runtime_source_authentication');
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

test('does not whitelist any unsupported claim in the initial factual snapshot', () => {
  assert.deepEqual(BAYE_FACTUAL_CONTEXT.verifiedClaimKeys, []);
});

test('detects multiple unsupported occurrences instead of stopping at the first match', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE réduit les coûts de 20 %. BAYE améliore les résultats de 35 %.'
  });
  assert.equal(result.findings.filter(item => item.id === 'unsupported_metric').length, 2);
});

test('a vague disclaimer after a positive claim does not excuse that claim', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE est certifié ISO 27001, même si ce point reste non vérifié.'
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('accepts a direct explicit denial in the same clause', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE ne possède pas de certification ISO 27001 à ce jour.'
  });
  assert.equal(result.findings.some(item => item.id === 'unsupported_certification'), false);
});

test('a denial in a previous sentence cannot exempt a later positive claim', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'Aucune certification n’est vérifiée. BAYE est certifié ISO 27001.'
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('a denial in a preceding clause cannot exempt a contrasting positive claim', () => {
  const result = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'Aucune certification n’est confirmée, toutefois BAYE est certifié ISO 27001.'
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('caller-supplied verified claimEvidence cannot authorize a certification claim', () => {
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
  assert.ok(result.findings.some(item => item.id === 'unsupported_certification'));
});

test('caller-supplied identity cannot replace BAYE canonical identity', () => {
  const context = {
    ...BAYE_FACTUAL_CONTEXT,
    identity: { creatorDisplayName: 'Autre Nom', company: 'AUTRE' }
  };
  const result = evaluateStudioResponse({
    prompt: 'Qui est le créateur de BAYE ?',
    output: 'BAYE a été créé par Autre Nom et développé par AUTRE.',
    context
  });
  assert.ok(result.findings.some(item => item.id === 'creator_name_missing'));
  assert.ok(result.findings.some(item => item.id === 'company_name_missing'));
});

test('detects common English partnership and predictive capability claims', () => {
  const result = evaluateStudioResponse({
    prompt: 'Explain BAYE capabilities',
    output: 'BAYE has an official partnership and advanced predictive analytics.'
  });
  assert.ok(result.findings.some(item => item.id === 'unsupported_partnership'));
  assert.ok(result.findings.some(item => item.id === 'unsupported_prediction'));
});


test('publication decision is explicit and fail-closed for unsupported claims', () => {
  const rejected = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE est certifié ISO 27001 et réduit les coûts de 35 %.'
  });
  assert.equal(rejected.decision, 'block');
  assert.equal(rejected.publishable, false);
  assert.equal(isStudioResponsePublishable(rejected), false);
});

test('publication decision allows a response only when all heuristic dimensions pass', () => {
  const accepted = evaluateStudioResponse({
    prompt: 'Présente BAYE',
    output: 'BAYE est une plateforme numérique développée par WEMAD. Sa vision est de mettre une technologie au service des idées, avec des capacités dont le niveau de disponibilité doit être décrit selon les preuves disponibles. Les fonctionnalités dépendantes de fournisseurs restent conditionnées par leur configuration et leur fonctionnement réel.'
  });
  assert.equal(accepted.decision, 'allow');
  assert.equal(accepted.publishable, true);
  assert.equal(isStudioResponsePublishable(accepted), true);
});

test('publication helper rejects missing, legacy and caller-forged evaluation objects', () => {
  assert.equal(isStudioResponsePublishable(null), false);
  assert.equal(isStudioResponsePublishable({ passedHeuristicChecks: true }), false);
  assert.equal(isStudioResponsePublishable({
    evaluator: 'baye-studio-heuristic-screen-v1.3',
    decision: 'allow',
    publishable: true,
    passedHeuristicChecks: false
  }), false);
});


test('local deterministic responses use accuracy and context checks without fabricated length requirements', () => {
  const calculation = evaluateStudioResponse({ prompt: 'calcule 1 + 1', output: 'Résultat : 2' });
  assert.equal(calculation.dimensions.accuracy.passed, true);
  assert.equal(calculation.dimensions.contextFidelity.passed, true);
  assert.equal(calculation.dimensions.usefulness.passed, false);
  assert.equal(isStudioResponsePublishable(calculation, { accuracyOnly: true }), true);
  assert.equal(isStudioResponsePublishable(calculation), false);
});
