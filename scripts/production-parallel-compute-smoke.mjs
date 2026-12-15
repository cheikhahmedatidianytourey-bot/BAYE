import assert from 'node:assert/strict';

const officialGatewayOrigin = 'https://baye-ai-gateway.onrender.com';
const gatewayUrl = new URL(process.env.BAYE_GATEWAY_URL || officialGatewayOrigin);
if (gatewayUrl.origin !== officialGatewayOrigin || gatewayUrl.pathname !== '/'
  || gatewayUrl.search || gatewayUrl.hash || gatewayUrl.username || gatewayUrl.password) {
  throw new Error('Production smoke checks may only send credentials to the official BAYE Gateway origin.');
}
const baseUrl = officialGatewayOrigin;
const taskQueueToken = process.env.BAYE_TASK_QUEUE_TOKEN;
const hasTaskQueueToken = typeof taskQueueToken === 'string' && taskQueueToken.length >= 32;
const timeoutMs = 10000;

async function request(path, options = {}, authenticated = true) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { accept: 'application/json', ...(options.headers || {}) };
    if (authenticated && hasTaskQueueToken) headers.authorization = 'Bearer ' + taskQueueToken;
    const response = await fetch(baseUrl + path, {
      ...options,
      signal: controller.signal,
      redirect: 'error',
      headers
    });
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : null; }
    catch { throw new Error(path + ' returned non-JSON response (HTTP ' + response.status + ')'); }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

const health = await request('/health', {}, false);
assert.equal(health.status, 200, '/health must return HTTP 200');
assert.equal(health.body?.status, 'ok');
assert.equal(health.body?.service, 'BAYE AI gateway');
console.log('PASS /health');

const status = await request('/api/parallel-compute/status');
if (!hasTaskQueueToken) {
  assert.equal(status.status, 503, 'parallel compute diagnostics must fail closed without a smoke-test token');
  const unauthenticatedSubmission = await request('/api/parallel-compute/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'sha256-benchmark', iterations: 1, workers: 1 })
  }, false);
  assert.equal(unauthenticatedSubmission.status, 503, 'unauthenticated submission must fail closed');
  const unauthenticatedLookup = await request('/api/parallel-compute/tasks/production-smoke-no-task-id', {}, false);
  assert.equal(unauthenticatedLookup.status, 503, 'unauthenticated lookup must fail closed');
  console.log('PASS parallel-compute status, submission and lookup fail closed without a token');
} else {
  assert.equal(status.status, 200, 'parallel compute status must return HTTP 200 with the configured bearer token');
  assert.equal(status.body?.maxWorkerSlots, 4);
  assert.equal(status.body?.maxPendingTasks, 20);
  assert.equal(status.body?.maxRetainedTasks, 100);
  assert.equal(status.body?.executionEnabled, true);
  assert.equal(status.body?.persistenceEnabled, false);
  assert.equal(status.body?.distributedExecutionEnabled, false);
  assert.equal(status.body?.gpuExecutionEnabled, false);
  assert.equal(status.body?.apiAuthenticationRequired, true);
  assert.equal(typeof status.body?.apiSubmissionEnabled, 'boolean');

  const unauthenticatedSubmission = await request('/api/parallel-compute/tasks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'sha256-benchmark', iterations: 1, workers: 1 })
  }, false);
  assert.equal(unauthenticatedSubmission.status, 401, 'unauthenticated submission must be rejected');
  const unauthenticatedLookup = await request('/api/parallel-compute/tasks/production-smoke-no-task-id', {}, false);
  assert.equal(unauthenticatedLookup.status, 401, 'unauthenticated lookup must be rejected');
  console.log('PASS authenticated diagnostics and unauthenticated task access rejection');
}

console.log(JSON.stringify({
  status: 'passed',
  gateway: baseUrl,
  checks: 4,
  authenticationMode: hasTaskQueueToken ? 'authenticated' : 'fail-closed-no-token',
  unauthenticatedRequestsRejected: true,
  taskSubmitted: false,
  taskExecuted: false,
  tokenReadOrChanged: false,
  executionScope: 'bounded local SHA-256 benchmark only',
  persistenceEnabled: false,
  distributedExecutionEnabled: false,
  gpuExecutionEnabled: false
}, null, 2));
