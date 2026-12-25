import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLocalChat, buildProviderUnavailableReply } from './local-chat-engine.js';

test('handles greetings without a provider', () => {
  const result = resolveLocalChat([{ role: 'user', content: 'Bonjour BAYE' }]);
  assert.equal(result.kind, 'greeting');
  assert.equal(result.capability.id, 'core.greeting');
  assert.equal(result.capability.externalProviderCalled, false);
  assert.equal(result.providerIndependent, true);
  assert.equal(result.localExecution.externalProviderCalled, false);
});

test('answers project creator identity from server-owned configuration', () => {
  const result = resolveLocalChat([{ role: 'user', content: 'Qui a créé BAYE ?' }]);
  assert.equal(result.kind, 'identity');
  assert.equal(result.capability.id, 'core.identity');
  assert.match(result.result, /Cheikh Ahmed Tidiané Touré/);
  assert.match(result.result, /WEMAD/);
  assert.match(result.result, /authentification/);
});

test('executes safe arithmetic locally', () => {
  const result = resolveLocalChat([{ role: 'user', content: 'Calcule (12 + 8) / 4' }]);
  assert.equal(result.kind, 'calculator');
  assert.equal(result.capability.id, 'core.calculator');
  assert.match(result.result, /5/);
  assert.equal(result.localExecution.deterministicCheck, true);
  assert.match(result.localExecution.workflowReceipt, /^[a-f0-9]{64}$/);
  assert.match(result.localExecution.verificationScope, /independent deterministic recomputation/);
});

test('rejects unsafe calculator syntax without evaluating it', () => {
  const result = resolveLocalChat([{ role: 'user', content: 'Calcule process.exit()' }]);
  assert.equal(result.kind, 'calculator_rejected');
  assert.equal(result.generated, false);
});

test('computes text statistics locally', () => {
  const result = resolveLocalChat([{ role: 'user', content: 'Compte les mots dans: BAYE construit un moteur local' }]);
  assert.equal(result.kind, 'text_stats');
  assert.equal(result.capability.id, 'core.text_stats');
  assert.match(result.result, /5 mots/);
  assert.equal(result.localExecution.deterministicCheck, true);
  assert.match(result.localExecution.workflowReceipt, /^[a-f0-9]{64}$/);
});

test('creates a deterministic mission plan but does not claim execution', () => {
  const result = resolveLocalChat([{ role: 'user', content: "Planifie la stratégie de lancement de l'entreprise BAYE" }]);
  assert.equal(result.kind, 'mission_plan');
  assert.equal(result.capability.id, 'core.mission_plan');
  assert.equal(result.capability.status, 'prepared_locally');
  assert.equal(result.localExecution.executionPerformed, false);
  assert.equal(result.localExecution.domainRoute.domain, 'business');
  assert.equal(result.localExecution.ownedRuntime, 'BAYE Owned Runtime');
  assert.match(result.result, /n'exécute pas les tâches/);
});

test('leaves unsupported complex requests for a generative model', () => {
  assert.equal(resolveLocalChat([{ role: 'user', content: 'Rédige une analyse détaillée des marchés mondiaux' }]), null);
});

test('provider outage fallback is explicit and does not fabricate task completion', () => {
  const result = buildProviderUnavailableReply('AI_PROVIDER_RATE_LIMITED');
  assert.equal(result.fallback, true);
  assert.equal(result.errorCode, 'AI_PROVIDER_RATE_LIMITED');
  assert.equal(result.generated, false);
  assert.match(result.result, /je préfère ne pas inventer/);
  assert.doesNotMatch(result.result, /service externe|fournisseur externe|moteur génératif/iu);
});
