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

test('Core runtime, safe workflow, compute planning and release evidence APIs fail closed', async t => {
  const port = await freePort();
  const taskQueueToken = 'test-only-baye-task-queue-token-32-bytes-minimum';
  const env = {
    ...process.env,
    PORT: String(port),
    DATABASE_URL: '',
    BAYE_DATABASE_URL: '',
    BAYE_DATASET_DATABASE_URL: '',
    BAYE_TASK_QUEUE_TOKEN: taskQueueToken,
    BAYE_MEMORY_TOKEN: '',
    BAYE_MONITOR_SECRET: ''
  };
  const child = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM');
  });

  const base = 'http://127.0.0.1:' + port;
  const authHeaders = { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken };

  const protectedRoutes = [
    ['GET', '/api/compute-worker/status'],
    ['POST', '/api/compute-worker/resources/inspect'],
    ['POST', '/api/compute-worker/dispatch/plan'],
    ['GET', '/api/controlled-task-queue/status'],
    ['GET', '/api/execution-gate/status'],
    ['POST', '/api/execution-gate/inspect'],
    ['GET', '/api/release-readiness'],
    ['POST', '/api/manual-test-evidence/validate']
  ];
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

  for (const [method, path] of protectedRoutes) {
    const response = await fetch(base + path, {
      method,
      ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: '{}' } : {})
    });
    assert.equal(response.status, 401, method + ' ' + path + ' must require the task queue token');
  }

  const runtimeUnauthorized = await fetch(base + '/api/independent-core/runtime', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ input: 'unauthorized probe' })
  });
  assert.equal(runtimeUnauthorized.status, 401);

  const runtimeResponse = await fetch(base + '/api/independent-core/runtime', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken },
    body: JSON.stringify({ input: 'Audit the BAYE API code and tests' })
  });
  assert.equal(runtimeResponse.status, 200);
  const runtime = await runtimeResponse.json();
  assert.equal(runtime.runtime, 'BAYE Owned Runtime');
  assert.equal(runtime.providerIndependent, true);
  assert.equal(runtime.generated, false);
  assert.equal(runtime.executionAvailable, false);
  assert.ok(runtime.response.plan.length > 0);

  const limitsResponse = await fetch(base + '/api/independent-core/workflow-limits');
  assert.equal(limitsResponse.status, 200);
  const limits = await limitsResponse.json();
  assert.equal(limits.maxSteps, 5);
  assert.deepEqual(limits.tools.sort(), ['calculator', 'text_stats']);
  assert.equal(limits.externalActions, false);

  const workflowUnauthorized = await fetch(base + '/api/independent-core/workflow', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ steps: [{ tool: 'calculator', input: { expression: '1+1' } }] })
  });
  assert.equal(workflowUnauthorized.status, 401);

  const workflowResponse = await fetch(base + '/api/independent-core/workflow', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + taskQueueToken },
    body: JSON.stringify({ steps: [
      { tool: 'calculator', input: { expression: '(12 + 8) / 4' } },
      { tool: 'text_stats', input: { text: 'BAYE core\nAPI tests' } }
    ] })
  });
  assert.equal(workflowResponse.status, 200);
  const workflow = await workflowResponse.json();
  assert.equal(workflow.status, 'completed');
  assert.equal(workflow.steps.length, 2);
  assert.equal(workflow.steps[0].output.result, 5);
  assert.equal(workflow.integrity.status, 'passed');
  assert.equal(workflow.truthEstablished, false);
  assert.equal(workflow.externalActions, false);

  const queueStatusResponse = await fetch(base + '/api/controlled-task-queue/status', { headers: authHeaders });
  assert.equal(queueStatusResponse.status, 200);
  const gateStatusResponse = await fetch(base + '/api/execution-gate/status', { headers: authHeaders });
  assert.equal(gateStatusResponse.status, 200);

  const computeStatusResponse = await fetch(base + '/api/compute-worker/status', { headers: authHeaders });
  assert.equal(computeStatusResponse.status, 200);
  const computeStatus = await computeStatusResponse.json();
  assert.equal(computeStatus.workerDispatchEnabled, false);
  assert.equal(computeStatus.executionEnabled, false);
  assert.equal(computeStatus.trainingStarted, false);

  const resourcesResponse = await fetch(base + '/api/compute-worker/resources/inspect', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ resources: [
      { id: 'cpu-local-1', kind: 'cpu', mode: 'local', capacity: 8, declaredAvailable: true }
    ] })
  });
  assert.equal(resourcesResponse.status, 200);
  const resources = await resourcesResponse.json();
  assert.equal(resources.status, 'inspected');
  assert.equal(resources.availableCount, 1);
  assert.equal(resources.dispatchEnabled, false);

  const dispatchResponse = await fetch(base + '/api/compute-worker/dispatch/plan', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      resources: [{ id: 'cpu-local-1', kind: 'cpu', mode: 'local', capacity: 8, declaredAvailable: true }],
      requiredKind: 'cpu',
      requiredCapacity: 4,
      maxResourceUnits: 10
    })
  });
  assert.equal(dispatchResponse.status, 200);
  const dispatch = await dispatchResponse.json();
  assert.equal(dispatch.status, 'planned');
  assert.equal(dispatch.plan.resourceId, 'cpu-local-1');
  assert.equal(dispatch.dispatchEnabled, false);
  assert.equal(dispatch.executionEnabled, false);
  assert.equal(dispatch.trainingStarted, false);

  const gateResponse = await fetch(base + '/api/execution-gate/inspect', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      taskType: 'dataset-validation',
      reference: 'dataset:test-1',
      manifest: { dataset: 'sample', rows: 12 }
    })
  });
  assert.equal(gateResponse.status, 200);
  const gate = await gateResponse.json();
  assert.equal(gate.status, 'policy-inspected');
  assert.equal(gate.receipt.checks.every(check => check.passed), true);
  assert.equal(gate.executionEnabled, false);
  assert.equal(gate.dispatchEnabled, false);

  const blockedGate = await fetch(base + '/api/execution-gate/inspect', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      taskType: 'shell',
      reference: 'unsafe:test',
      manifest: { command: 'echo unsafe' }
    })
  });
  assert.equal(blockedGate.status, 422);

  const readinessResponse = await fetch(base + '/api/release-readiness', { headers: authHeaders });
  assert.equal(readinessResponse.status, 200);
  const readiness = await readinessResponse.json();
  assert.equal(readiness.releaseDeclared, false);
  assert.equal(readiness.releaseReady, false);
  assert.equal(readiness.validatedFeatureCount, 0);
  assert.equal(readiness.featureCount, 11);
  assert.equal(readiness.blockerFeatureIds.length, 11);

  const evidenceResponse = await fetch(base + '/api/manual-test-evidence/validate', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      featureId: 'core-api',
      testCase: 'Validate deterministic runtime contract',
      outcome: 'passed',
      notes: 'Automated API contract test only.',
      evidenceRefs: ['ci:core-runtime-api'],
      testedAt: '2026-12-02T00:00:00.000Z',
      tester: 'automated-test'
    })
  });
  assert.equal(evidenceResponse.status, 200);
  const evidence = await evidenceResponse.json();
  assert.equal(evidence.valid, true);
  assert.equal(evidence.stored, false);
  assert.equal(evidence.certified, false);
  assert.equal(evidence.releaseReady, false);

  const invalidEvidence = await fetch(base + '/api/manual-test-evidence/validate', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      featureId: 'core-api',
      testCase: 'A failed test without defect notes',
      outcome: 'failed',
      notes: '',
      evidenceRefs: []
    })
  });
  assert.equal(invalidEvidence.status, 400);
});
