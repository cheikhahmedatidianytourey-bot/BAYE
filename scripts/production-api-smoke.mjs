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
const retries = 24;
const retryDelayMs = 15000;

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

async function waitForGateway() {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const result = await request('/health', {}, false);
      if (result.status === 200 && result.body?.status === 'ok') return result.body;
      lastError = new Error('/health returned HTTP ' + result.status);
    } catch (error) {
      lastError = error;
    }
    if (attempt < retries) {
      console.log('Gateway not ready (' + attempt + '/' + retries + '): ' + lastError.message);
      await new Promise(resolve => setTimeout(resolve, retryDelayMs));
    }
  }
  throw new Error('Gateway did not become healthy: ' + (lastError?.message || 'unknown error'));
}

const health = await waitForGateway();
assert.equal(health.service, 'BAYE AI gateway');
console.log('PASS /health');

const checks = [
  ['/api/independent-core/status', body => {
    assert.equal(body.providerIndependent, true);
    assert.equal(body.trainedFoundationModel, false);
  }],
  ['/api/compute-worker/status', body => {
    assert.equal(body.executionEnabled, false);
    assert.equal(body.workerDispatchEnabled, false);
  }],
  ['/api/controlled-task-queue/status', body => {
    assert.ok(body && typeof body === 'object');
  }],
  ['/api/execution-gate/status', body => {
    assert.equal(body.executionEnabled, false);
    assert.equal(body.dispatchEnabled, false);
    assert.equal(body.provisioningEnabled, false);
  }],
  ['/api/release-readiness', body => {
    assert.equal(body.releaseReady, false);
    assert.equal(body.releaseDeclared, false);
    assert.equal(body.validatedFeatureCount, 0);
    assert.equal(body.featureCount, 11);
  }],
  ['/api/independent-core/tools', body => {
    const ids = body.tools.map(tool => tool.id).sort();
    assert.deepEqual(ids, ['calculator', 'text_stats']);
  }]
];

for (const [path, validate] of checks) {
  const result = await request(path);
  if (!hasTaskQueueToken) {
    assert.equal(result.status, 503, path + ' must fail closed when no smoke-test token is configured');
    console.log('PASS protected ' + path + ' fails closed (HTTP 503)');
    continue;
  }
  assert.equal(result.status, 200, path + ' must return HTTP 200 with the configured bearer token');
  validate(result.body);
  console.log('PASS authenticated ' + path);
}

// This POST performs policy inspection only. No task is submitted or run.
const preflight = await request('/api/execution-gate/inspect', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    taskType: 'dataset-validation',
    reference: 'production-smoke-read-only',
    manifest: { purpose: 'health-check', mode: 'preflight-only' }
  })
});
if (!hasTaskQueueToken) {
  assert.equal(preflight.status, 503, 'execution-gate inspection must fail closed without a token');
  console.log('PASS protected POST /api/execution-gate/inspect fails closed (HTTP 503)');
} else {
  assert.equal(preflight.status, 200, '/api/execution-gate/inspect must return HTTP 200');
  assert.equal(preflight.body.status, 'policy-inspected');
  assert.equal(preflight.body.executionEnabled, false);
  assert.equal(preflight.body.dispatchEnabled, false);
  assert.equal(preflight.body.receipt?.executionEnabled, false);
  assert.equal(preflight.body.receipt?.dispatchEnabled, false);
  console.log('PASS authenticated POST /api/execution-gate/inspect (preflight only)');
}

console.log(JSON.stringify({
  status: 'passed',
  gateway: baseUrl,
  checks: checks.length + 2,
  authenticationMode: hasTaskQueueToken ? 'authenticated' : 'fail-closed-no-token',
  executionEnabled: false,
  dispatchEnabled: false,
  releaseReady: false
}, null, 2));
