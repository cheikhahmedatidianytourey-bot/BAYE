import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createReplicationWatchdog } from './snapshot-integrity-evidence-watchdog.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baye-g99-watchdog-write-'));
  const directories = {};
  for (const name of ['primary', 'replica', 'journal']) {
    directories[name] = path.join(root, name);
    fs.mkdirSync(directories[name]);
  }
  const primaryLedgerFile = path.join(root, 'primary-ledger.jsonl');
  const replicaLedgerFile = path.join(root, 'replica-ledger.jsonl');
  fs.writeFileSync(primaryLedgerFile, 'primary\\n');
  fs.writeFileSync(replicaLedgerFile, 'replica\\n');
  const stateFile = path.join(root, 'watch-state.json');
  return {
    root,
    stateFile,
    config: {
      primaryDirectory: directories.primary,
      replicaDirectory: directories.replica,
      journalDirectory: directories.journal,
      primaryLedgerFile,
      replicaLedgerFile,
      stateFile,
      intervalMs: 60_000
    }
  };
}

test('failed atomic replacement preserves the last committed state and can be retried', async () => {
  const f = fixture();
  const backupFile = path.join(f.root, 'committed-state.backup');
  const blockerFile = path.join(f.stateFile, 'do-not-delete.txt');
  const temporaryFile = path.join(path.dirname(f.stateFile), '.watch-state.json.' + process.pid + '.tmp');
  try {
    let clockCalls = 0;
    let monitorCalls = 0;
    const watchdog = createReplicationWatchdog(f.config, {
      now: () => clockCalls++ === 0 ? '2026-11-29T21:00:00.000Z' : '2026-11-29T21:01:00.000Z',
      monitor: async () => monitorCalls++ === 0
        ? { status: 'healthy', healthy: true, findings: [], journal: { sequence: 20, entryHash: 'e'.repeat(64) } }
        : { status: 'degraded', healthy: false, findings: ['synthetic_degradation'], journal: { sequence: 21, entryHash: 'f'.repeat(64) } }
    });

    const initial = await watchdog.runOnce();
    assert.equal(initial.watchState.totalCycles, 1);
    const committedBytes = fs.readFileSync(f.stateFile, 'utf8');
    assert.deepEqual(JSON.parse(committedBytes), initial.watchState);

    // Make the destination unreplaceable after startup, simulating a failed commit/rename.
    fs.renameSync(f.stateFile, backupFile);
    fs.mkdirSync(f.stateFile);
    fs.writeFileSync(blockerFile, 'preserve this destination');

    await assert.rejects(watchdog.runOnce());
    assert.equal(fs.readFileSync(backupFile, 'utf8'), committedBytes);
    assert.equal(fs.readFileSync(blockerFile, 'utf8'), 'preserve this destination');
    assert.equal(fs.existsSync(temporaryFile), false);
    assert.deepEqual(watchdog.getStatus().state, initial.watchState);

    // Restore the destination and retry: the failed attempt must not consume a cycle.
    fs.rmSync(f.stateFile, { recursive: true, force: true });
    fs.renameSync(backupFile, f.stateFile);
    assert.equal(fs.readFileSync(f.stateFile, 'utf8'), committedBytes);

    const retried = await watchdog.runOnce();
    assert.equal(retried.status, 'degraded');
    assert.equal(retried.watchState.totalCycles, 2);
    assert.equal(retried.watchState.consecutiveFailures, 1);
    assert.equal(retried.watchState.firstUnresolvedAt, '2026-11-29T21:01:00.000Z');
    assert.equal(retried.watchState.lastJournalSequence, 21);
    assert.equal(retried.watchState.lastJournalHash, 'f'.repeat(64));
    assert.deepEqual(JSON.parse(fs.readFileSync(f.stateFile, 'utf8')), retried.watchState);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
