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

test('independent Core API exposes deterministic planning and allowlisted tools only', async t => {
  const port = await freePort();
  const taskQueueToken = 'test-only-baye-task-queue-token-32-bytes-minimum';
  const env = {
    ...process.env,
    PORT: String(port),
    DATABASE_URL: '',
    BAYE_DATABASE_URL: '',
    BAYE_DATASET_DATABASE_URL: '',
    BAYE_TASK_QUEUE_TOKEN: taskQueueToken
  };
  const child = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM');
  });

  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  let lastError = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) {
      throw new Error('Gateway exited before health check: ' + child.exitCode);
    }
    try {
      const response = await fetch(base + '/health');
      if (response.ok) {
        ready = true;
        break;
      }
    } catch (error) {
      lastError = error;
    }
    await delay(100);
  }
  assert.equal(ready, true, 'Gateway did not become healthy: ' + String(lastError));

  const statusResponse = await fetch(base + '/api/independent-core/status');
  assert.equal(statusResponse.status, 200);
  const status = await statusResponse.json();
  assert.equal(status.providerIndependent, true);
  assert.equal(status.trainedFoundationModel, false);
  assert.equal(status.executionEnabled, true);
  assert.equal(status.modules.find(module => module.id === 'planner')?.state, 'active');

  const catalogResponse = await fetch(base + '/api/independent-core/tools');
  assert.equal(catalogResponse.status, 200);
  const catalog = await catalogResponse.json();
  assert.deepEqual(catalog.tools.map(tool => tool.id).sort(), ['calculator', 'text_stats']);
  assert.match(catalog.scope, /no external side effects/);

  const unauthorizedTool = await fetch(base + '/api/independent-core/tools/execute', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ tool: 'calculator', input: { expression: '1+1' } })
  });
  assert.equal(unauthorizedTool.status, 401);
  const invalidTokenTool = await fetch(base + '/api/independent-core/tools/execute', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer invalid-token' },
    body: JSON.stringify({ tool: 'calculator', input: { expression: '1+1' } })
  });
  assert.equal(invalidTokenTool.status, 401);

  const unauthorizedPlan = await fetch(base + '/api/independent-core/plan', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ mission: 'unauthorized probe' })
  });
  assert.equal(unauthorizedPlan.status, 401);

  const calculatorResponse = await fetch(base + '/api/independent-core/tools/execute', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken },
    body: JSON.stringify({ tool: 'calculator', input: { expression: '(12 + 8) / 4' } })
  });
  assert.equal(calculatorResponse.status, 200);
  const calculator = await calculatorResponse.json();
  assert.equal(calculator.result.result, 5);
  assert.equal(calculator.result.verification.status, 'passed');
  assert.equal(calculator.result.verification.truthEstablished, false);
  assert.equal(calculator.verification.status, 'passed');
  assert.equal(calculator.verification.truthEstablished, false);

  const statsResponse = await fetch(base + '/api/independent-core/tools/execute', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken },
    body: JSON.stringify({ tool: 'text_stats', input: { text: 'BAYE core\nAPI tests' } })
  });
  assert.equal(statsResponse.status, 200);
  const stats = await statsResponse.json();
  assert.equal(stats.result.words, 4);
  assert.equal(stats.result.lines, 2);

  const rejectedTool = await fetch(base + '/api/independent-core/tools/execute', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken },
    body: JSON.stringify({ tool: 'shell', input: { command: 'echo unsafe' } })
  });
  assert.equal(rejectedTool.status, 400);
  assert.match((await rejectedTool.json()).error, /non autorisé/);

  const planResponse = await fetch(base + '/api/independent-core/plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken },
    body: JSON.stringify({ mission: 'Auditer et tester le code API de BAYE' })
  });
  assert.equal(planResponse.status, 200);
  const plan = await planResponse.json();
  assert.equal(plan.core, 'BAYE Independent Intelligence Core');
  assert.equal(plan.domain, 'engineering');
  assert.equal(plan.steps.length, 5);
  assert.equal(plan.verificationRequired, true);
  assert.match(plan.disclaimer, /ne réalise pas les étapes externes/);

  const invalidPlan = await fetch(base + '/api/independent-core/plan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken },
    body: JSON.stringify({ mission: '   ' })
  });
  assert.equal(invalidPlan.status, 400);
});
