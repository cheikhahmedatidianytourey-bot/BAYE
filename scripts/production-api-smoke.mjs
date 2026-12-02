import assert from 'node:assert/strict';

const baseUrl = (process.env.BAYE_GATEWAY_URL || 'https://baye-ai-gateway.onrender.com').replace(/\\/$/, '');
const timeoutMs = 10000;
const retries = 24;
const retryDelayMs = 15000;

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

async function waitForGateway() {
  let lastError;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const result = await request('/health');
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
  assert.equal(result.status, 200, path + ' must return HTTP 200');
  validate(result.body);
  console.log('PASS ' + path);
}

// This POST performs policy inspection only. The gate contract explicitly keeps
// execution, dispatch and provisioning disabled; no task is submitted or run.
const preflight = await request('/api/execution-gate/inspect', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    taskType: 'dataset-validation',
    reference: 'production-smoke-read-only',
    manifest: { purpose: 'health-check', mode: 'preflight-only' }
  })
});
assert.equal(preflight.status, 200, '/api/execution-gate/inspect must return HTTP 200');
assert.equal(preflight.body.status, 'policy-inspected');
assert.equal(preflight.body.executionEnabled, false);
assert.equal(preflight.body.dispatchEnabled, false);
assert.equal(preflight.body.receipt?.executionEnabled, false);
assert.equal(preflight.body.receipt?.dispatchEnabled, false);
console.log('PASS POST /api/execution-gate/inspect (preflight only)');

console.log(JSON.stringify({
  status: 'passed',
  gateway: baseUrl,
  checks: checks.length + 2,
  executionEnabled: false,
  dispatchEnabled: false,
  releaseReady: false
}, null, 2));
