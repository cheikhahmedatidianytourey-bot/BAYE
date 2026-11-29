import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createReplicationWatchdog } from './snapshot-integrity-evidence-watchdog.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baye-g98-watchdog-restart-'));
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

const healthy = () => ({
  status: 'healthy',
  healthy: true,
  findings: [],
  journal: { sequence: 12, entryHash: 'd'.repeat(64) }
});

test('watchdog restores persisted failure history after a process restart', async () => {
  const f = fixture();
  try {
    const firstTimestamp = '2026-11-29T20:00:00.000Z';
    const secondTimestamp = '2026-11-29T20:01:00.000Z';
    const firstProcess = createReplicationWatchdog(f.config, {
      now: () => firstTimestamp,
      monitor: async () => { throw new Error('synthetic interruption'); }
    });

    const interrupted = await firstProcess.runOnce();
    assert.equal(interrupted.status, 'monitor_error');
    assert.equal(interrupted.watchState.totalCycles, 1);
    assert.equal(interrupted.watchState.consecutiveFailures, 1);
    assert.equal(interrupted.watchState.firstUnresolvedAt, firstTimestamp);
    assert.deepEqual(JSON.parse(fs.readFileSync(f.stateFile, 'utf8')), interrupted.watchState);

    // A new watchdog instance models a process restart using the same durable state file.
    const restarted = createReplicationWatchdog(f.config, {
      now: () => secondTimestamp,
      monitor: async () => { throw new Error('second synthetic interruption'); }
    });
    assert.deepEqual(restarted.getStatus().state, interrupted.watchState);

    const resumed = await restarted.runOnce();
    assert.equal(resumed.status, 'monitor_error');
    assert.equal(resumed.watchState.totalCycles, 2);
    assert.equal(resumed.watchState.consecutiveFailures, 2);
    assert.equal(resumed.watchState.firstUnresolvedAt, firstTimestamp);
    assert.equal(resumed.watchState.lastObservedAt, secondTimestamp);
    assert.deepEqual(JSON.parse(fs.readFileSync(f.stateFile, 'utf8')), resumed.watchState);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('restart ignores an orphaned partial temp file and advances only the committed state', async () => {
  const f = fixture();
  try {
    const firstProcess = createReplicationWatchdog(f.config, {
      now: () => '2026-11-29T20:02:00.000Z',
      monitor: async () => { throw new Error('synthetic interruption'); }
    });
    const interrupted = await firstProcess.runOnce();
    const committedBytes = fs.readFileSync(f.stateFile, 'utf8');

    // Simulate a temp file left behind by a process that stopped before rename.
    const orphan = path.join(path.dirname(f.stateFile), '.watch-state.json.999999.tmp');
    fs.writeFileSync(orphan, '{"schemaVersion":1,"status":"partial"');

    const restarted = createReplicationWatchdog(f.config, {
      now: () => '2026-11-29T20:03:00.000Z',
      monitor: async () => healthy()
    });
    assert.deepEqual(restarted.getStatus().state, interrupted.watchState);
    assert.equal(fs.readFileSync(f.stateFile, 'utf8'), committedBytes);

    const recovered = await restarted.runOnce();
    assert.equal(recovered.status, 'healthy');
    assert.equal(recovered.watchState.totalCycles, 2);
    assert.equal(recovered.watchState.consecutiveFailures, 0);
    assert.equal(recovered.watchState.firstUnresolvedAt, null);
    assert.equal(recovered.watchState.lastHealthyAt, '2026-11-29T20:03:00.000Z');
    assert.equal(recovered.watchState.lastJournalSequence, 12);
    assert.equal(recovered.watchState.lastJournalHash, 'd'.repeat(64));
    assert.deepEqual(JSON.parse(fs.readFileSync(f.stateFile, 'utf8')), recovered.watchState);
    assert.equal(fs.readFileSync(orphan, 'utf8'), '{"schemaVersion":1,"status":"partial"');
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
