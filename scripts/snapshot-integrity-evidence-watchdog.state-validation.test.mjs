import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createReplicationWatchdog } from './snapshot-integrity-evidence-watchdog.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'baye-g100-watchdog-state-'));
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

test('watchdog refuses truncated persisted JSON and preserves the original bytes', () => {
  const f = fixture();
  const truncated = '{"schemaVersion":1,"status":"healthy","totalCycles":';
  try {
    fs.writeFileSync(f.stateFile, truncated);
    assert.throws(
      () => createReplicationWatchdog(f.config),
      error => error instanceof SyntaxError
    );
    assert.equal(fs.readFileSync(f.stateFile, 'utf8'), truncated);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('watchdog refuses structurally invalid persisted state without overwriting it', () => {
  const f = fixture();
  const malformed = JSON.stringify({
    schemaVersion: 1,
    status: 'healthy',
    consecutiveFailures: 0,
    totalCycles: 'not-a-safe-integer'
  });
  try {
    fs.writeFileSync(f.stateFile, malformed);
    assert.throws(
      () => createReplicationWatchdog(f.config),
      /watch state is malformed; refusing to overwrite it/
    );
    assert.equal(fs.readFileSync(f.stateFile, 'utf8'), malformed);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});

test('watchdog refuses a symlink as its persisted state file and preserves its target', () => {
  const f = fixture();
  const targetFile = path.join(f.root, 'state-target.json');
  const targetBytes = JSON.stringify({
    schemaVersion: 1,
    status: 'healthy',
    consecutiveFailures: 0,
    totalCycles: 4
  });
  try {
    fs.writeFileSync(targetFile, targetBytes);
    fs.symlinkSync(targetFile, f.stateFile);
    assert.throws(
      () => createReplicationWatchdog(f.config),
      /watch state must be a regular file, not a symlink/
    );
    assert.equal(fs.readFileSync(targetFile, 'utf8'), targetBytes);
    assert.equal(fs.lstatSync(f.stateFile).isSymbolicLink(), true);
  } finally {
    fs.rmSync(f.root, { recursive: true, force: true });
  }
});
