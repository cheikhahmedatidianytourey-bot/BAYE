import { validateProjectFiles } from './project-output-validator.js';

const MAX_TIMEOUT_MS = 120_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_FILES = 200;
const MAX_TOTAL_BYTES = 2_000_000;
const MAX_OUTPUT_CHARS = 12_000;
const REQUIRED_CAPABILITIES = Object.freeze({
  isolatedExecution: true,
  disposableWorkspace: true,
  resourceLimitsEnforced: true,
  timeoutEnforced: true,
  networkAccess: false,
  hostFilesystemAccess: false,
  repositoryAccess: false
});

function validateSandbox(sandbox) {
  if (!sandbox || typeof sandbox.execute !== 'function') {
    return { code: 'SANDBOX_ADAPTER_REQUIRED' };
  }
  const capabilities = sandbox.capabilities;
  if (!capabilities || typeof capabilities !== 'object') {
    return { code: 'SANDBOX_CAPABILITIES_REQUIRED' };
  }
  for (const [name, expected] of Object.entries(REQUIRED_CAPABILITIES)) {
    if (capabilities[name] !== expected) {
      return { code: 'SANDBOX_CAPABILITY_MISMATCH', capability: name };
    }
  }
  return null;
}

function validateBuildManifest(files) {
  const structural = validateProjectFiles(files, {
    maxFiles: MAX_FILES,
    maxTotalBytes: MAX_TOTAL_BYTES
  });
  if (!structural.passed) return { passed: false, stage: 'preflight', structural, issues: structural.issues };

  const pkgFile = files.find(file => file.path === 'package.json');
  if (!pkgFile) return { passed: false, stage: 'preflight', issues: [{ code: 'PACKAGE_JSON_REQUIRED' }] };

  let pkg;
  try {
    pkg = JSON.parse(pkgFile.content);
  } catch {
    return { passed: false, stage: 'preflight', issues: [{ code: 'PACKAGE_JSON_INVALID' }] };
  }
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return { passed: false, stage: 'preflight', issues: [{ code: 'PACKAGE_JSON_NOT_OBJECT' }] };
  }
  if (!pkg.scripts || typeof pkg.scripts.build !== 'string' || !pkg.scripts.build.trim()) {
    return { passed: false, stage: 'preflight', issues: [{ code: 'BUILD_SCRIPT_MISSING' }] };
  }
  return { passed: true, structural };
}

/**
 * Executes only a fixed npm build command through a trusted disposable sandbox.
 * This module never spawns local processes and never falls back to host execution.
 */
export async function runProjectBuildTest(files, { sandbox, timeoutMs = 30_000 } = {}) {
  const manifest = validateBuildManifest(files);
  if (!manifest.passed) return { ...manifest, scope: 'sandbox_build_test' };

  if (!Number.isInteger(timeoutMs) || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
    return {
      passed: false,
      stage: 'configuration',
      issues: [{ code: 'TIMEOUT_OUT_OF_RANGE', min: MIN_TIMEOUT_MS, max: MAX_TIMEOUT_MS }],
      scope: 'sandbox_build_test'
    };
  }

  const adapterIssue = validateSandbox(sandbox);
  if (adapterIssue) {
    return {
      passed: false,
      stage: 'configuration',
      issues: [adapterIssue],
      scope: 'sandbox_build_test',
      limitation: 'A trusted isolated sandbox adapter is required. No code is executed locally.'
    };
  }

  const safeFiles = Object.freeze(files.map(file => Object.freeze({
    path: file.path,
    content: file.content
  })));
  const limits = Object.freeze({
    timeoutMs,
    maxOutputChars: MAX_OUTPUT_CHARS,
    maxFiles: MAX_FILES,
    maxTotalBytes: MAX_TOTAL_BYTES,
    networkAccess: false,
    hostFilesystemAccess: false,
    repositoryAccess: false,
    workspace: 'disposable'
  });
  const controller = new AbortController();
  let timer;
  try {
    const execution = Promise.resolve().then(() => sandbox.execute({
      files: safeFiles,
      command: 'npm',
      args: Object.freeze(['run', 'build']),
      timeoutMs,
      network: false,
      limits,
      signal: controller.signal
    }));
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('sandbox execution timed out'));
      }, timeoutMs);
    });
    const result = await Promise.race([execution, timeout]);

    if (!result || typeof result !== 'object' ||
        !Number.isInteger(result.exitCode) ||
        typeof result.timedOut !== 'boolean' ||
        (result.stdout !== undefined && typeof result.stdout !== 'string') ||
        (result.stderr !== undefined && typeof result.stderr !== 'string')) {
      return {
        passed: false,
        stage: 'execution',
        issues: [{ code: 'SANDBOX_RESULT_INVALID' }],
        scope: 'sandbox_build_test'
      };
    }

    const passed = result.exitCode === 0 && !result.timedOut;
    return {
      passed,
      stage: 'build',
      exitCode: result.exitCode,
      timedOut: result.timedOut,
      stdout: String(result.stdout ?? '').slice(-MAX_OUTPUT_CHARS),
      stderr: String(result.stderr ?? '').slice(-MAX_OUTPUT_CHARS),
      issues: passed ? [] : [{ code: result.timedOut ? 'BUILD_TIMEOUT' : 'BUILD_FAILED' }],
      scope: 'sandbox_build_test',
      execution: {
        workspace: 'disposable',
        workspacePersisted: false,
        repositoryModified: false,
        networkAccess: false
      }
    };
  } catch (error) {
    const timedOut = controller.signal.aborted;
    return {
      passed: false,
      stage: 'build',
      issues: [{ code: timedOut ? 'BUILD_TIMEOUT' : 'SANDBOX_EXECUTION_ERROR' }],
      error: String(error?.message ?? error).slice(0, 500),
      scope: 'sandbox_build_test',
      execution: {
        workspace: 'disposable',
        workspacePersisted: false,
        repositoryModified: false,
        networkAccess: false
      }
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
