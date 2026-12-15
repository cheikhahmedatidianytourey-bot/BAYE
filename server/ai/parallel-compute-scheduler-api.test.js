import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createParallelComputeSchedulerRouter } from './parallel-compute-scheduler-api.js';

test('parallel compute diagnostics fail closed without a valid bearer token', async () => {
  const token = 'test-internal-token-'.padEnd(40, 'x');
  const scheduler = {
    status: () => ({ state: 'idle' }),
    submit: () => ({ accepted: true, id: 'task-test-123' }),
    get: () => null
  };
  const app = express();
  app.use(express.json());
  app.use('/api/parallel-compute', createParallelComputeSchedulerRouter({
    scheduler,
    getToken: () => token
  }));
  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}/api/parallel-compute`;

  try {
    const deniedStatus = await fetch(base + '/status');
    assert.equal(deniedStatus.status, 401);

    const deniedResources = await fetch(base + '/resources');
    assert.equal(deniedResources.status, 401);

    const invalidResources = await fetch(base + '/resources', {
      headers: { Authorization: 'Bearer invalid-token' }
    });
    assert.equal(invalidResources.status, 401);

    const allowedResources = await fetch(base + '/resources', {
      headers: { Authorization: 'Bearer ' + token }
    });
    assert.equal(allowedResources.status, 200);
    const resourcesPayload = await allowedResources.json();
    assert.equal(typeof resourcesPayload, 'object');
    assert.notEqual(resourcesPayload, null);

    const allowedStatus = await fetch(base + '/status', {
      headers: { Authorization: 'Bearer ' + token }
    });
    assert.equal(allowedStatus.status, 200);
    const payload = await allowedStatus.json();
    assert.equal(payload.apiAuthenticationRequired, true);
  } finally {
    server.close();
    await once(server, 'close');
  }
});

test('parallel compute diagnostics stay disabled when the token is missing', async () => {
  const scheduler = {
    status: () => ({ state: 'idle' }),
    submit: () => ({ accepted: true, id: 'task-test-456' }),
    get: () => null
  };
  const app = express();
  app.use('/api/parallel-compute', createParallelComputeSchedulerRouter({
    scheduler,
    getToken: () => undefined
  }));
  const server = app.listen(0);
  await once(server, 'listening');
  const address = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/parallel-compute/status`);
    assert.equal(response.status, 503);
  } finally {
    server.close();
    await once(server, 'close');
  }
});
