import { Render } from '@renderinc/sdk';

const MAX_TIMEOUT_MS = 120_000;
const SANDBOX_RUNTIME_SECONDS = 180;
const STARTUP_TIMEOUT_MS = 60_000;
const CLEANUP_TIMEOUT_MS = 15_000;
const POLL_INTERVAL_MS = 250;
const MAX_OUTPUT_CHARS = 12_000;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function ensureNotAborted(signal) {
  if (signal?.aborted) throw new Error('Sandbox build cancelled');
}

function appendBounded(current, next) {
  return (current + next).slice(-MAX_OUTPUT_CHARS);
}

function quoteShellPath(path) {
  return "'" + path.replace(/'/g, "'\\''") + "'";
}

async function runSetupCommand(sandboxes, sandboxId, command, ownerId, signal) {
  const stream = await sandboxes.exec(sandboxId, command, ownerId, signal);
  let exitCode = null;
  for await (const event of stream) {
    if (event.type === 'exit') exitCode = event.exit_code;
  }
  if (exitCode !== 0) throw new Error(`Sandbox setup command failed (exit ${exitCode ?? 'unknown'})`);
}

async function confirmTerminated(sandboxes, sandboxId, ownerId) {
  const deadline = Date.now() + CLEANUP_TIMEOUT_MS;
  let lastStatus = 'unknown';
  while (Date.now() < deadline) {
    const current = await sandboxes.get(sandboxId, ownerId);
    lastStatus = current?.status ?? 'unknown';
    if (lastStatus === 'terminated') return true;
    await sleep(POLL_INTERVAL_MS);
  }
  throw new Error(`Sandbox termination not confirmed (last status: ${lastStatus})`);
}

/**
 * Creates an opt-in Render sandbox adapter.
 * The pinned image must contain Node.js 24, npm, GNU timeout and the exact
 * build dependencies for the submitted project. No dependency installation
 * or network access is performed by this adapter.
 */
export function createRenderSandboxAdapter({ client, buildId, plan, ownerId }) {
  if (!client?.sandboxes || typeof client.sandboxes.create !== 'function') {
    throw new Error('Render sandbox client is required');
  }
  if (typeof buildId !== 'string' || !buildId.trim()) {
    throw new Error('A prebuilt sandbox image build ID is required');
  }
  if (typeof plan !== 'string' || !plan.trim()) {
    throw new Error('An explicit sandbox compute plan is required');
  }
  if (typeof ownerId !== 'string' || !/^tea-[a-zA-Z0-9_-]+$/.test(ownerId)) {
    throw new Error('A valid Render workspace ID is required');
  }

  const sandboxes = client.sandboxes;
  return Object.freeze({
    capabilities: Object.freeze({
      isolatedExecution: true,
      disposableWorkspace: true,
      resourceLimitsEnforced: true,
      timeoutEnforced: true,
      networkAccess: false,
      hostFilesystemAccess: false,
      repositoryAccess: false
    }),

    async execute({ files, timeoutMs, signal }) {
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > MAX_TIMEOUT_MS) {
        throw new Error('Sandbox timeout is outside the supported range');
      }
      ensureNotAborted(signal);

      let sandboxId;
      let exitCode = null;
      let timedOut = false;
      let stdout = '';
      let stderr = '';
      let executionError = null;
      let cleanupConfirmed = false;
      const timeoutSeconds = Math.ceil(timeoutMs / 1_000);

      try {
        const created = await sandboxes.create({
          buildId,
          plan,
          ownerId,
          timeoutSeconds: SANDBOX_RUNTIME_SECONDS,
          idleTimeoutSeconds: 300,
          networkPolicy: { type: 'deny-all' }
        });
        sandboxId = created.id;
        if (typeof sandboxId !== 'string' || !sandboxId) {
          throw new Error('Render did not return a sandbox ID');
        }
        if (created.plan !== plan || created.networkPolicy?.type !== 'deny-all' ||
            created.timeoutSeconds !== SANDBOX_RUNTIME_SECONDS) {
          throw new Error('Render sandbox did not confirm the requested plan, network policy and lifetime');
        }
        ensureNotAborted(signal);

        await sandboxes.waitUntilRunning(sandboxId, {
          ownerId,
          timeoutMs: STARTUP_TIMEOUT_MS,
          signal
        });
        ensureNotAborted(signal);

        await runSetupCommand(sandboxes, sandboxId, 'mkdir -p /workspace', ownerId, signal);
        for (const file of files) {
          ensureNotAborted(signal);
          const parent = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '';
          if (parent) {
            await runSetupCommand(
              sandboxes,
              sandboxId,
              `mkdir -p ${quoteShellPath(`/workspace/${parent}`)}`,
              ownerId,
              signal
            );
          }
          await sandboxes.upload(
            sandboxId,
            `/workspace/${file.path}`,
            file.content,
            ownerId,
            { signal }
          );
        }
        ensureNotAborted(signal);

        const controller = new AbortController();
        const abortFromCaller = () => controller.abort();
        if (signal?.aborted) controller.abort();
        else signal?.addEventListener('abort', abortFromCaller, { once: true });
        const timer = setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);

        try {
          const stream = await sandboxes.exec(
            sandboxId,
            `cd /workspace && timeout -k 2s ${timeoutSeconds}s npm run build`,
            ownerId,
            controller.signal
          );
          for await (const event of stream) {
            if (event.type === 'output') {
              if (event.stream === 'stderr') stderr = appendBounded(stderr, event.data);
              else stdout = appendBounded(stdout, event.data);
            } else if (event.type === 'exit') {
              exitCode = event.exit_code;
            }
          }
          if (exitCode === null) throw new Error('Sandbox execution ended without an exit event');
          if (exitCode === 124 || exitCode === 137) timedOut = true;
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', abortFromCaller);
        }
      } catch (error) {
        executionError = String(error?.message ?? error).slice(0, 500);
        if (signal?.aborted) timedOut = true;
      } finally {
        if (sandboxId) {
          try {
            await sandboxes.terminate(sandboxId, ownerId);
            cleanupConfirmed = await confirmTerminated(sandboxes, sandboxId, ownerId);
          } catch (error) {
            executionError = [executionError, `CLEANUP_UNCONFIRMED: ${String(error?.message ?? error).slice(0, 300)}`]
              .filter(Boolean).join('; ');
          }
        }
      }

      return {
        exitCode: cleanupConfirmed && !executionError ? exitCode : (exitCode ?? 1),
        timedOut,
        stdout,
        stderr,
        cleanupConfirmed,
        ...(executionError ? { error: executionError } : {})
      };
    }
  });
}

/** Returns null unless sandbox execution is explicitly enabled by deployment config. */
export async function createConfiguredRenderSandboxAdapter(env = process.env) {
  if (env.BAYE_RENDER_SANDBOX_ENABLED !== 'true') return null;
  const required = [
    'RENDER_API_KEY',
    'RENDER_WORKSPACE_ID',
    'BAYE_RENDER_SANDBOX_BUILD_ID',
    'BAYE_RENDER_SANDBOX_PLAN'
  ];
  const missing = required.filter(key => typeof env[key] !== 'string' || !env[key].trim());
  if (missing.length) {
    throw new Error(`Render sandbox configuration incomplete: ${missing.join(', ')}`);
  }
  const client = new Render({
    token: env.RENDER_API_KEY,
    ownerId: env.RENDER_WORKSPACE_ID
  });
  return createRenderSandboxAdapter({
    client,
    buildId: env.BAYE_RENDER_SANDBOX_BUILD_ID,
    plan: env.BAYE_RENDER_SANDBOX_PLAN,
    ownerId: env.RENDER_WORKSPACE_ID
  });
}
