import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createConfiguredRenderSandboxAdapter,
  createRenderSandboxAdapter
} from '../server/render-sandbox-adapter.js';

function fakeClient({ exitCode = 0, omitExit = false, failTerminate = false, onUpload } = {}) {
  const calls = [];
  const client = {
    sandboxes: {
      async create(input) {
        calls.push(['create', input]);
        return {
          id: 'sbx-test-1',
          plan: input.plan,
          networkPolicy: input.networkPolicy,
          timeoutSeconds: input.timeoutSeconds
        };
      },
      async waitUntilRunning(id, options) {
        calls.push(['wait', id, options]);
      },
      async exec(id, command, ownerId, signal) {
        calls.push(['exec', id, command, ownerId, signal]);
        return (async function* () {
          if (command.includes('npm run build')) {
            yield { type: 'output', stream: 'stdout', data: 'build output' };
            if (!omitExit) yield { type: 'exit', exit_code: exitCode };
          } else {
            yield { type: 'exit', exit_code: 0 };
          }
        })();
      },
      async upload(id, path, content, ownerId, options) {
        calls.push(['upload', id, path, content, ownerId, options]);
        onUpload?.(options?.signal);
      },
      async terminate(id, ownerId) {
        calls.push(['terminate', id, ownerId]);
        if (failTerminate) throw new Error('termination request failed');
      },
      async get(id, ownerId) {
        calls.push(['get', id, ownerId]);
        return { id, status: 'terminated' };
      }
    }
  };
  return { client, calls };
}

const config = {
  buildId: 'build-verified-image',
  plan: 'starter',
  ownerId: 'tea-test-workspace'
};

test('refuses to construct an adapter without explicit image, plan and workspace', () => {
  const { client } = fakeClient();
  assert.throws(() => createRenderSandboxAdapter({ client, ...config, buildId: '' }), /build ID/);
  assert.throws(() => createRenderSandboxAdapter({ client, ...config, plan: '' }), /compute plan/);
  assert.throws(() => createRenderSandboxAdapter({ client, ...config, ownerId: 'invalid' }), /workspace ID/);
});

test('is disabled by default and never initializes Render without explicit opt-in', async () => {
  assert.equal(await createConfiguredRenderSandboxAdapter({}), null);
});

test('requires all Render credentials and a prebuilt image when enabled', async () => {
  await assert.rejects(
    createConfiguredRenderSandboxAdapter({ BAYE_RENDER_SANDBOX_ENABLED: 'true' }),
    /configuration incomplete/
  );
});

test('creates deny-all disposable sandbox, uploads only supplied files and confirms termination', async () => {
  const { client, calls } = fakeClient();
  const adapter = createRenderSandboxAdapter({ client, ...config });
  const result = await adapter.execute({
    files: [{ path: 'src/app.js', content: 'console.log("test")' }],
    timeoutMs: 5_000
  });
  assert.equal(result.exitCode, 0);
  assert.equal(result.cleanupConfirmed, true);
  const create = calls.find(call => call[0] === 'create')[1];
  assert.equal(create.networkPolicy.type, 'deny-all');
  assert.equal(create.buildId, config.buildId);
  assert.equal(create.plan, config.plan);
  assert.ok(calls.some(call => call[0] === 'upload' && call[2] === '/workspace/src/app.js'));
  assert.ok(calls.some(call => call[0] === 'exec' && call[2].includes('mkdir -p')));
  assert.ok(calls.some(call => call[0] === 'terminate'));
  assert.ok(calls.some(call => call[0] === 'get'));
});

test('does not report success when sandbox termination cannot be confirmed', async () => {
  const { client } = fakeClient({ failTerminate: true });
  const adapter = createRenderSandboxAdapter({ client, ...config });
  const result = await adapter.execute({
    files: [{ path: 'package.json', content: '{}' }],
    timeoutMs: 5_000
  });
  assert.equal(result.cleanupConfirmed, false);
  assert.notEqual(result.exitCode, 0);
  assert.match(result.error, /CLEANUP_UNCONFIRMED/);
});

test('does not accept a stream without a terminal exit event', async () => {
  const { client } = fakeClient({ omitExit: true });
  const adapter = createRenderSandboxAdapter({ client, ...config });
  const result = await adapter.execute({
    files: [{ path: 'package.json', content: '{}' }],
    timeoutMs: 5_000
  });
  assert.equal(result.cleanupConfirmed, true);
  assert.notEqual(result.exitCode, 0);
  assert.match(result.error, /without an exit event/);
});

test('bounds captured output', async () => {
  const { client } = fakeClient();
  client.sandboxes.exec = async (id, command) => (async function* () {
    if (command.includes('npm run build')) {
      yield { type: 'output', stream: 'stdout', data: 'x'.repeat(20_000) };
      yield { type: 'exit', exit_code: 1 };
    } else {
      yield { type: 'exit', exit_code: 0 };
    }
  })();
  const adapter = createRenderSandboxAdapter({ client, ...config });
  const result = await adapter.execute({
    files: [{ path: 'package.json', content: '{}' }],
    timeoutMs: 5_000
  });
  assert.equal(result.stdout.length, 12_000);
});

test('propagates cancellation during upload and still terminates the created sandbox', async () => {
  const controller = new AbortController();
  const { client, calls } = fakeClient({ onUpload: () => controller.abort() });
  const adapter = createRenderSandboxAdapter({ client, ...config });
  const result = await adapter.execute({
    files: [{ path: 'package.json', content: '{}' }],
    timeoutMs: 5_000,
    signal: controller.signal
  });
  assert.equal(result.timedOut, true);
  assert.equal(result.cleanupConfirmed, true);
  assert.ok(calls.some(call => call[0] === 'terminate'));
  assert.notEqual(result.exitCode, 0);
});
