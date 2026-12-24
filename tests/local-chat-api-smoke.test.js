import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('chat uses deterministic local core before requiring a provider', async t => {
  const port = await freePort();
  const env = {
    ...process.env,
    PORT: String(port),
    DATABASE_URL: '',
    BAYE_DATABASE_URL: '',
    AI_API_KEY: '',
    BAYE_GIGUK_ENABLED: 'false'
  };
  const child = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM');
  });

  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  let lastError = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) throw new Error('Gateway exited before health check: ' + child.exitCode);
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch (error) { lastError = error; }
    await delay(100);
  }
  assert.equal(ready, true, 'Gateway did not become healthy: ' + String(lastError));

  const greeting = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Bonjour BAYE' }] })
  });
  assert.equal(greeting.status, 200);
  const greetingBody = await greeting.json();
  assert.equal(greetingBody.provider, 'baye-local-core');
  assert.equal(greetingBody.kind, 'greeting');
  assert.equal(greetingBody.conversation.handledLocally, true);

  const calculation = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Calcule (12 + 8) / 4' }] })
  });
  assert.equal(calculation.status, 200);
  const calculationBody = await calculation.json();
  assert.equal(calculationBody.kind, 'calculator');
  assert.match(calculationBody.result, /5/);
  assert.equal(calculationBody.capability.id, 'core.calculator');
  assert.equal(calculationBody.capability.externalProviderCalled, false);

  const builderHandoff = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Crée une application de gestion scolaire' }] })
  });
  assert.equal(builderHandoff.status, 200);
  const builderBody = await builderHandoff.json();
  assert.equal(builderBody.kind, 'global_module_handoff');
  assert.equal(builderBody.provider, 'baye-global-router');
  assert.equal(builderBody.handoff.target, 'Builder');
  assert.equal(builderBody.handoff.executionStarted, false);
  assert.equal(builderBody.generated, false);
  assert.equal(builderBody.handoff.status, 'provider_not_configured');

  const academyHandoff = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Résous cet exercice de physique' }] })
  });
  assert.equal(academyHandoff.status, 200);
  assert.equal((await academyHandoff.json()).handoff.target, 'Academy');

  const motionHandoff = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Génère une vidéo de présentation' }] })
  });
  assert.equal(motionHandoff.status, 200);
  assert.equal((await motionHandoff.json()).handoff.target, 'Motion');

  const capabilities = await fetch(base + '/api/capabilities');
  assert.equal(capabilities.status, 200);
  const capabilityBody = await capabilities.json();
  assert.ok(capabilityBody.global.capabilities.some(item => item.id === 'video.cleaner' && item.status === 'not_present_in_web_repository'));

  const studioCode = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'Code', messages: [{ role: 'user', content: 'Montre-moi comment écrire une boucle for' }] })
  });
  assert.equal(studioCode.status, 200);
  const studioCodeBody = await studioCode.json();
  assert.equal(studioCodeBody.requestKind, 'Code');
  assert.equal(studioCodeBody.domainRouting.domain, 'computer_science');

  const invalidKind = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'OWNER', messages: [{ role: 'user', content: 'Bonjour' }] })
  });
  assert.equal(invalidKind.status, 400);

  const unsupported = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Rédige une analyse détaillée des marchés mondiaux' }] })
  });
  assert.equal(unsupported.status, 200);
  const unsupportedBody = await unsupported.json();
  assert.equal(unsupportedBody.kind, 'provider_unavailable_fallback');
  assert.equal(unsupportedBody.fallback, true);
  assert.equal(unsupportedBody.generated, false);
  assert.equal(unsupportedBody.domainRouting.domain, 'economics');
});

test('Global chat exposes deterministic text statistics and plan tools without a provider', async t => {
  const port = await freePort();
  const env = {
    ...process.env,
    PORT: String(port),
    DATABASE_URL: '',
    BAYE_DATABASE_URL: '',
    AI_API_KEY: '',
    BAYE_GIGUK_ENABLED: 'false'
  };
  const child = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM');
  });

  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  let lastError = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) throw new Error('Gateway exited before health check: ' + child.exitCode);
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch (error) { lastError = error; }
    await delay(100);
  }
  assert.equal(ready, true, 'Gateway did not become healthy: ' + String(lastError));

  const textStats = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Compte les mots dans: BAYE construit un moteur local' }] })
  });
  assert.equal(textStats.status, 200);
  const textStatsBody = await textStats.json();
  assert.equal(textStatsBody.kind, 'text_stats');
  assert.equal(textStatsBody.capability.id, 'core.text_stats');
  assert.equal(textStatsBody.provider, 'baye-local-core');
  assert.equal(textStatsBody.generated, false);
  assert.equal(textStatsBody.localExecution.externalProviderCalled, false);
  assert.match(textStatsBody.result, /5 mots/);

  const localPlan = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Planifie la stratégie de lancement de BAYE' }] })
  });
  assert.equal(localPlan.status, 200);
  const localPlanBody = await localPlan.json();
  assert.equal(localPlanBody.kind, 'mission_plan');
  assert.equal(localPlanBody.generated, false);
  assert.equal(localPlanBody.localExecution.externalProviderCalled, false);
  assert.equal(localPlanBody.localExecution.executionPerformed, false);
  assert.equal(localPlanBody.capability.id, 'core.mission_plan');
  assert.equal(localPlanBody.capability.status, 'prepared_locally');
  assert.match(localPlanBody.result, /n'exécute pas les tâches/);
});

