import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { enqueueControlledTask } from '../server/ai/controlled-task-queue.js';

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

async function startGateway(t, taskQueueToken = '') {
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: '',
      BAYE_DATABASE_URL: '',
      BAYE_DATASET_DATABASE_URL: '',
      BAYE_TASK_QUEUE_TOKEN: taskQueueToken,
      BAYE_MEMORY_TOKEN: '',
      BAYE_MONITOR_SECRET: ''
    },
    stdio: 'ignore'
  });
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
  return base;
}

const json = (method, body, token) => ({
  method,
  headers: {
    'content-type': 'application/json',
    ...(token ? { authorization: 'Bearer ' + token } : {})
  },
  ...(body === undefined ? {} : { body: JSON.stringify(body) })
});

test('G68 queue metadata validation rejects non-allowlisted types and oversized references', () => {
  const unsafeType = enqueueControlledTask({
    taskType: 'shell',
    reference: 'g68:unsafe-type'
  });
  assert.equal(unsafeType.status, 'rejected');
  assert.match(unsafeType.error, /allowlisted/);

  const oversizedReference = enqueueControlledTask({
    taskType: 'dataset-validation',
    reference: 'x'.repeat(161)
  });
  assert.equal(oversizedReference.status, 'rejected');
  assert.match(oversizedReference.error, /reference/);
});

test('G68 queue API fails closed when no queue token is configured', async t => {
  const base = await startGateway(t);
  const statusResponse = await fetch(base + '/api/controlled-task-queue/status');
  assert.equal(statusResponse.status, 503);

  const createResponse = await fetch(base + '/api/controlled-task-queue/tasks', json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:no-token'
  }));
  assert.equal(createResponse.status, 503);
  assert.match((await createResponse.json()).error, /disabled/);

  const listResponse = await fetch(base + '/api/controlled-task-queue/tasks');
  assert.equal(listResponse.status, 503);
});

test('G68 queue API enforces bearer access and safe lifecycle transitions', async t => {
  const token = 'g68-test-only-queue-token-'.padEnd(40, 'x');
  const base = await startGateway(t, token);
  const url = base + '/api/controlled-task-queue/tasks';

  const missingAuth = await fetch(url, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:missing-auth'
  }));
  assert.equal(missingAuth.status, 401);

  const invalidAuth = await fetch(url, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:invalid-auth'
  }, 'wrong-token'));
  assert.equal(invalidAuth.status, 401);

  const create = await fetch(url, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:controlled-lifecycle'
  }, token));
  assert.equal(create.status, 201);
  const created = await create.json();
  assert.equal(created.status, 'queued');
  assert.equal(created.task.stage, 'queued');
  assert.equal(created.executionEnabled, false);
  assert.equal(created.task.payloadExecution, false);
  assert.equal(Object.hasOwn(created.task, 'payload'), false);
  const id = created.task.id;

  const listUnauthorized = await fetch(url);
  assert.equal(listUnauthorized.status, 401);
  const list = await fetch(url, { headers: { authorization: 'Bearer ' + token } });
  assert.equal(list.status, 200);
  assert.ok((await list.json()).items.some(task => task.id === id));

  const read = await fetch(url + '/' + id, { headers: { authorization: 'Bearer ' + token } });
  assert.equal(read.status, 200);
  assert.equal((await read.json()).task.id, id);

  const pending = await fetch(url + '/' + id + '/stage', json('POST', { stage: 'review-pending' }, token));
  assert.equal(pending.status, 200);
  const pendingBody = await pending.json();
  assert.equal(pendingBody.task.stage, 'review-pending');
  assert.equal(pendingBody.executionEnabled, false);
  assert.equal(pendingBody.payloadExecution, false);

  const missingBlockReason = await fetch(url + '/' + id + '/stage', json('POST', { stage: 'blocked' }, token));
  assert.equal(missingBlockReason.status, 400);

  const blocked = await fetch(url + '/' + id + '/stage', json('POST', {
    stage: 'blocked',
    note: 'G68 security review required'
  }, token));
  assert.equal(blocked.status, 200);
  assert.equal((await blocked.json()).task.stage, 'blocked');

  const reopen = await fetch(url + '/' + id + '/stage', json('POST', { stage: 'queued' }, token));
  assert.equal(reopen.status, 422);

  const missingTask = await fetch(url + '/missing-task-id', {
    headers: { authorization: 'Bearer ' + token }
  });
  assert.equal(missingTask.status, 404);
});

test('G68 execution gate requires authentication and rejects unsafe inputs', async t => {
  const token = 'g68-test-only-execution-token-'.padEnd(40, 'x');
  const base = await startGateway(t, token);
  const endpoint = base + '/api/execution-gate/inspect';

  const unauthorized = await fetch(endpoint, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:unauthorized',
    manifest: { version: 1 }
  }, token));
  assert.equal(unauthorized.status, 401);

  const valid = await fetch(endpoint, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:canonical-a',
    manifest: { z: 1, a: { second: true, first: 'ok' } }
  }, token));
  assert.equal(valid.status, 200);
  const validBody = await valid.json();
  assert.equal(validBody.status, 'policy-inspected');
  assert.equal(validBody.executionEnabled, false);
  assert.equal(validBody.dispatchEnabled, false);
  assert.equal(validBody.receipt.executionEnabled, false);
  assert.equal(validBody.receipt.dispatchEnabled, false);
  assert.equal(validBody.receipt.provisioningEnabled, false);
  assert.ok(validBody.receipt.checks.every(check => check.passed));

  const reordered = await fetch(endpoint, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:canonical-b',
    manifest: { a: { first: 'ok', second: true }, z: 1 }
  }, token));
  assert.equal(reordered.status, 200);
  const reorderedBody = await reordered.json();
  assert.equal(reorderedBody.receipt.manifestDigest, validBody.receipt.manifestDigest);

  const unsafeType = await fetch(endpoint, json('POST', {
    taskType: 'shell',
    reference: 'g68:unsafe',
    manifest: { command: 'echo unsafe' }
  }, token));
  assert.equal(unsafeType.status, 422);

  const missingManifest = await fetch(endpoint, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:missing-manifest'
  }, token));
  assert.equal(missingManifest.status, 422);

  const oversizedManifest = await fetch(endpoint, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:oversized',
    manifest: { content: 'x'.repeat(9000) }
  }, token));
  assert.equal(oversizedManifest.status, 422);

  const deeplyNested = {};
  let cursor = deeplyNested;
  for (let depth = 0; depth < 35; depth++) {
    cursor.child = {};
    cursor = cursor.child;
  }
  const depthLimit = await fetch(endpoint, json('POST', {
    taskType: 'dataset-validation',
    reference: 'g68:depth-limit',
    manifest: deeplyNested
  }, token));
  assert.equal(depthLimit.status, 422);

  const invalidShape = await fetch(endpoint, json('POST', [], token));
  assert.equal(invalidShape.status, 400);
});
