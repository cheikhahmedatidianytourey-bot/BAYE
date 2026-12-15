import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createServer } from 'node:http';
import { createParallelTaskScheduler } from '../server/ai/parallel-task-scheduler.js';
import { createParallelComputeSchedulerRouter } from '../server/ai/parallel-compute-scheduler-api.js';

const TOKEN = 'test-only-parallel-compute-token-123456';

async function withServer(handler, run) {
  const app = express();
  app.use(express.json({ limit: '20kb' }));
  app.use('/api/parallel-compute', handler);
  const server = createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    await run('http://127.0.0.1:' + address.port);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

test('parallel compute status requires authentication and reports bounded local-only scope', async () => {
  const scheduler = createParallelTaskScheduler({ executor: async () => ({
    status: 'completed', result: { outputsMatch: true }
  }) });
  const router = createParallelComputeSchedulerRouter({ scheduler, getToken: () => TOKEN });
  await withServer(router, async base => {
    const denied = await fetch(base + '/api/parallel-compute/status');
    assert.equal(denied.status, 401);
    const response = await fetch(base + '/api/parallel-compute/status', {
      headers: { authorization: 'Bearer ' + TOKEN }
    });
    assert.equal(response.status, 200);
    const status = await response.json();
    assert.equal(status.maxWorkerSlots, 4);
    assert.equal(status.maxPendingTasks, 20);
    assert.equal(status.persistenceEnabled, false);
    assert.equal(status.distributedExecutionEnabled, false);
    assert.equal(status.gpuExecutionEnabled, false);
    assert.equal(status.apiAuthenticationRequired, true);
    assert.equal(status.apiSubmissionEnabled, true);
  });
});

test('task submission requires a configured bearer token', async () => {
  const scheduler = createParallelTaskScheduler({ executor: async () => ({
    status: 'completed', result: { outputsMatch: true }
  }) });
  const router = createParallelComputeSchedulerRouter({ scheduler, getToken: () => TOKEN });
  await withServer(router, async base => {
    const path = base + '/api/parallel-compute/tasks';
    const body = JSON.stringify({ kind: 'sha256-benchmark', iterations: 8, workers: 1 });
    assert.equal((await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 401);
    assert.equal((await fetch(path, { method: 'POST', headers: {
      authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json'
    }, body })).status, 201);
  });
});

test('authenticated task can be submitted, completed and retrieved without a task-list route', async () => {
  const scheduler = createParallelTaskScheduler({ executor: async () => ({
    status: 'completed', result: { outputsMatch: true, digest: 'verified-test-digest' }
  }) });
  const router = createParallelComputeSchedulerRouter({ scheduler, getToken: () => TOKEN });
  await withServer(router, async base => {
    const headers = { authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json' };
    const submitted = await fetch(base + '/api/parallel-compute/tasks', {
      method: 'POST', headers,
      body: JSON.stringify({ kind: 'sha256-benchmark', iterations: 8, workers: 1 })
    });
    assert.equal(submitted.status, 201);
    const { task } = await submitted.json();
    await scheduler.waitForIdle();
    const fetched = await fetch(base + '/api/parallel-compute/tasks/' + task.id, { headers });
    assert.equal(fetched.status, 200);
    const payload = await fetched.json();
    assert.equal(payload.task.status, 'completed');
    assert.equal(payload.task.result.result.outputsMatch, true);
    assert.equal((await fetch(base + '/api/parallel-compute/tasks', { headers })).status, 404);
  });
});

test('disabled token configuration returns 503 and invalid task input returns 400', async () => {
  const scheduler = createParallelTaskScheduler();
  const disabledRouter = createParallelComputeSchedulerRouter({ scheduler, getToken: () => undefined });
  await withServer(disabledRouter, async base => {
    const response = await fetch(base + '/api/parallel-compute/tasks', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'sha256-benchmark' })
    });
    assert.equal(response.status, 503);
    const status = await fetch(base + '/api/parallel-compute/status');
    assert.equal(status.status, 503);
  });

  const enabledRouter = createParallelComputeSchedulerRouter({ scheduler, getToken: () => TOKEN });
  await withServer(enabledRouter, async base => {
    const response = await fetch(base + '/api/parallel-compute/tasks', {
      method: 'POST', headers: {
        authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json'
      }, body: JSON.stringify({ kind: 'shell', command: 'not-allowed' })
    });
    assert.equal(response.status, 400);
    const extraField = await fetch(base + '/api/parallel-compute/tasks', {
      method: 'POST', headers: {
        authorization: 'Bearer ' + TOKEN, 'content-type': 'application/json'
      }, body: JSON.stringify({ kind: 'sha256-benchmark', command: 'ignored', iterations: 5 })
    });
    assert.equal(extraField.status, 400);
  });
});

test('unknown task IDs return 404 and malformed router dependencies are rejected', async () => {
  assert.throws(() => createParallelComputeSchedulerRouter({ scheduler: {} }), /scheduler/i);
  assert.throws(() => createParallelComputeSchedulerRouter({ getToken: 'not-a-function' }), /getToken/i);
  const router = createParallelComputeSchedulerRouter({ getToken: () => TOKEN });
  await withServer(router, async base => {
    const response = await fetch(base + '/api/parallel-compute/tasks/missing', {
      headers: { authorization: 'Bearer ' + TOKEN }
    });
    assert.equal(response.status, 404);
  });
});
