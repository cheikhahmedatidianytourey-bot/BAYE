import assert from 'node:assert/strict';

const baseUrl = (process.env.BAYE_GATEWAY_URL || 'https://baye-ai-gateway.onrender.com').replace(/\/$/, '');
const timeoutMs = 10000;

async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(baseUrl + path, {
      ...options,
      signal: controller.signal,
      headers: { accept: 'application/json', ...(options.headers || {}) }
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

const health = await request('/health');
assert.equal(health.status, 200, '/health must return HTTP 200');
assert.equal(health.body?.status, 'ok');
assert.equal(health.body?.service, 'BAYE AI gateway');
console.log('PASS /health');

const status = await request('/api/parallel-compute/status');
assert.equal(status.status, 200, 'parallel compute status must return HTTP 200');
assert.equal(status.body?.maxWorkerSlots, 4);
assert.equal(status.body?.maxPendingTasks, 20);
assert.equal(status.body?.maxRetainedTasks, 100);
assert.equal(status.body?.executionEnabled, true);
assert.equal(status.body?.persistenceEnabled, false);
assert.equal(status.body?.distributedExecutionEnabled, false);
assert.equal(status.body?.gpuExecutionEnabled, false);
assert.equal(status.body?.apiAuthenticationRequired, true);
assert.equal(typeof status.body?.apiSubmissionEnabled, 'boolean');
console.log('PASS GET /api/parallel-compute/status');

const unauthenticatedSubmission = await request('/api/parallel-compute/tasks', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ kind: 'sha256-benchmark', iterations: 1, workers: 1 })
});
const expectedAuthStatus = status.body.apiSubmissionEnabled ? 401 : 503;
assert.equal(
  unauthenticatedSubmission.status,
  expectedAuthStatus,
  'unauthenticated submission must be rejected without creating a task'
);
console.log('PASS unauthenticated POST /api/parallel-compute/tasks (HTTP ' + expectedAuthStatus + ')');

const unauthenticatedLookup = await request('/api/parallel-compute/tasks/production-smoke-no-task-id');
assert.equal(
  unauthenticatedLookup.status,
  expectedAuthStatus,
  'unauthenticated task lookup must be rejected before task lookup'
);
console.log('PASS unauthenticated GET /api/parallel-compute/tasks/:id (HTTP ' + expectedAuthStatus + ')');

console.log(JSON.stringify({
  status: 'passed',
  gateway: baseUrl,
  checks: 4,
  apiSubmissionEnabled: status.body.apiSubmissionEnabled,
  unauthenticatedRequestsRejected: true,
  taskSubmitted: false,
  taskExecuted: false,
  tokenReadOrChanged: false,
  executionScope: 'bounded local SHA-256 benchmark only',
  persistenceEnabled: false,
  distributedExecutionEnabled: false,
  gpuExecutionEnabled: false
}, null, 2));
