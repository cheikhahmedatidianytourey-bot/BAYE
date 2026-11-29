import test from 'node:test';
import assert from 'node:assert/strict';
import { runProjectBuildTest } from '../server/project-build-test-runner.js';

const files = [
  { path: 'package.json', content: JSON.stringify({ scripts: { build: 'vite build' } }) },
  { path: 'src/main.js', content: 'console.log("safe build fixture")' }
];
const capabilities = {
  isolatedExecution: true,
  disposableWorkspace: true,
  resourceLimitsEnforced: true,
  timeoutEnforced: true,
  networkAccess: false,
  hostFilesystemAccess: false,
  repositoryAccess: false
};
function adapter(overrides = {}) {
  return {
    capabilities,
    async execute() {
      return { exitCode: 0, timedOut: false, cleanupConfirmed: true, stdout: 'build ok', stderr: '' };
    },
    ...overrides
  };
}

test('refuses to execute when no sandbox adapter is supplied', async () => {
  const result = await runProjectBuildTest(files);
  assert.equal(result.passed, false);
  assert.equal(result.stage, 'configuration');
  assert.equal(result.issues[0].code, 'SANDBOX_ADAPTER_REQUIRED');
});

test('rejects adapters that cannot prove isolation and deny-all boundaries', async () => {
  const unsafe = adapter({ capabilities: { ...capabilities, networkAccess: true } });
  const result = await runProjectBuildTest(files, { sandbox: unsafe });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'SANDBOX_CAPABILITY_MISMATCH');
  assert.equal(result.issues[0].capability, 'networkAccess');
});

test('runs only the fixed build command through a verified disposable adapter', async () => {
  let request;
  const sandbox = adapter({
    async execute(input) {
      request = input;
      return { exitCode: 0, timedOut: false, cleanupConfirmed: true, stdout: 'build passed', stderr: '' };
    }
  });
  const result = await runProjectBuildTest(files, { sandbox });
  assert.equal(result.passed, true);
  assert.equal(result.stage, 'build');
  assert.equal(request.command, 'npm');
  assert.deepEqual(request.args, ['run', 'build']);
  assert.equal(request.network, false);
  assert.equal(request.limits.workspace, 'disposable');
  assert.equal(request.limits.repositoryAccess, false);
  assert.equal(Object.isFrozen(request.files), true);
  assert.equal(result.execution.repositoryModified, false);
  assert.equal(result.cleanupConfirmed, true);
});

test('rejects invalid package manifests before sandbox allocation', async () => {
  let called = false;
  const sandbox = adapter({ async execute() { called = true; return { exitCode: 0, timedOut: false, cleanupConfirmed: true }; } });
  const result = await runProjectBuildTest([{ path: 'package.json', content: '{bad' }], { sandbox });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'PACKAGE_JSON_INVALID');
  assert.equal(called, false);
});

test('rejects manifests without a build script before sandbox allocation', async () => {
  let called = false;
  const sandbox = adapter({ async execute() { called = true; return { exitCode: 0, timedOut: false, cleanupConfirmed: true }; } });
  const result = await runProjectBuildTest([{ path: 'package.json', content: '{}' }], { sandbox });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'BUILD_SCRIPT_MISSING');
  assert.equal(called, false);
});

test('rejects invalid timeout bounds', async () => {
  const result = await runProjectBuildTest(files, { sandbox: adapter(), timeoutMs: 121_000 });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'TIMEOUT_OUT_OF_RANGE');
});

test('marks failed builds without treating them as successful', async () => {
  const result = await runProjectBuildTest(files, {
    sandbox: adapter({ async execute() { return { exitCode: 2, timedOut: false, cleanupConfirmed: true, stderr: 'compile error' }; } })
  });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'BUILD_FAILED');
  assert.equal(result.exitCode, 2);
});

test('rejects malformed sandbox evidence', async () => {
  const result = await runProjectBuildTest(files, {
    sandbox: adapter({ async execute() { return { exitCode: '0', timedOut: false, cleanupConfirmed: true }; } })
  });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'SANDBOX_RESULT_INVALID');
});

test('waits for adapter cleanup after timeout before returning timeout evidence', async () => {
  let signal;
  let cleanupFinished = false;
  const sandbox = adapter({
    async execute(input) {
      signal = input.signal;
      return new Promise(resolve => signal.addEventListener('abort', () => {
        setTimeout(() => {
          cleanupFinished = true;
          resolve({ exitCode: 124, timedOut: true, cleanupConfirmed: true, stdout: '', stderr: 'timeout' });
        }, 10);
      }, { once: true }));
    }
  });
  const result = await runProjectBuildTest(files, { sandbox, timeoutMs: 1_000 });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'BUILD_TIMEOUT');
  assert.equal(signal.aborted, true);
  assert.equal(cleanupFinished, true);
  assert.equal(result.cleanupConfirmed, true);
});

test('never reports success when cleanup is unconfirmed, even after a zero exit code', async () => {
  const result = await runProjectBuildTest(files, {
    sandbox: adapter({ async execute() { return { exitCode: 0, timedOut: false, cleanupConfirmed: false }; } })
  });
  assert.equal(result.passed, false);
  assert.equal(result.issues[0].code, 'BUILD_CLEANUP_UNCONFIRMED');
});

test('bounds returned build output', async () => {
  const result = await runProjectBuildTest(files, {
    sandbox: adapter({ async execute() { return { exitCode: 1, timedOut: false, cleanupConfirmed: true, stdout: 'x'.repeat(20_000) }; } })
  });
  assert.equal(result.stdout.length, 12_000);
});
