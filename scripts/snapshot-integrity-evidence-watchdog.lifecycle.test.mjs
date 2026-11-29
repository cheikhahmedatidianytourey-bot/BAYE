import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createReplicationWatchdog } from './snapshot-integrity-evidence-watchdog.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baye-g97-watchdog-lifecycle-'));
  const directories = {};
  for (const name of ['primary', 'replica', 'journal']) {
    directories[name] = path.join(root, name);
    fs.mkdirSync(directories[name]);
  }
  const primaryLedgerFile = path.join(root, 'primary-ledger.jsonl');
  const replicaLedgerFile = path.join(root, 'replica-ledger.jsonl');
  fs.writeFileSync(primaryLedgerFile, 'primary\\n');
  fs.writeFileSync(replicaLedgerFile, 'replica\\n');
  return {
    root,
    config: {
      primaryDirectory: directories.primary,
      replicaDirectory: directories.replica,
      journalDirectory: directories.journal,
      primaryLedgerFile,
      replicaLedgerFile,
      stateFile: path.join(root, 'watch-state.json'),
      intervalMs: 60_000
    }
  };
}

const healthy = () => ({
  status: 'healthy',
  healthy: true,
  findings: [],
  journal: { sequence: 9, entryHash: 'c'.repeat(64) }
});

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('concurrent runOnce calls share one monitor cycle and one persisted transition', async () => {
  const f = fixture();
  try {
    const gate = deferred();
    let calls = 0;
    const watchdog = createReplicationWatchdog(f.config, {
      now: () => '2026-11-29T19:00:00.000Z',
      monitor: async () => { calls += 1; await gate.promise; return healthy(); }
    });

    const first = watchdog.runOnce();
    const second = watchdog.runOnce();
    await Promise.resolve();
    assert.equal(calls, 1, 'only one monitor invocation should be active');

    gate.resolve();
    const [a, b] = await Promise.all([first, second]);
    assert.deepEqual(a, b);
    assert.equal(calls, 1);
    assert.equal(a.watchState.totalCycles, 1);
    assert.equal(a.watchState.consecutiveFailures, 0);
    assert.equal(JSON.parse(fs.readFileSync(f.config.stateFile, 'utf8')).totalCycles, 1);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('stop waits for an active cycle to persist before reporting shutdown complete', async () => {
  const f = fixture();
  try {
    const gate = deferred();
    let completed = false;
    const watchdog = createReplicationWatchdog(f.config, {
      now: () => '2026-11-29T19:01:00.000Z',
      monitor: async () => { await gate.promise; return healthy(); }
    });

    const cycle = watchdog.runOnce().then(result => { completed = true; return result; });
    await Promise.resolve();
    const stopping = watchdog.stop();
    await Promise.resolve();
    assert.equal(completed, false, 'shutdown must wait while the monitor cycle is active');

    gate.resolve();
    const [result, stopped] = await Promise.all([cycle, stopping]);
    assert.equal(completed, true);
    assert.equal(stopped.stopped, true);
    assert.equal(stopped.state.totalCycles, 1);
    assert.equal(result.watchState.totalCycles, 1);
    assert.equal(watchdog.getStatus().running, false);
    assert.equal(JSON.parse(fs.readFileSync(f.config.stateFile, 'utf8')).status, 'healthy');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
