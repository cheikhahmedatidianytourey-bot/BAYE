import test from 'node:test';
import assert from 'node:assert/strict';
import { createParallelTaskScheduler } from '../server/ai/parallel-task-scheduler.js';

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('scheduler accepts only bounded allowlisted benchmark tasks', () => {
  const scheduler = createParallelTaskScheduler({ executor: async () => ({ status: 'completed', result: { outputsMatch: true } }) });
  assert.equal(scheduler.submit({ kind: 'shell', iterations: 10, workers: 1 }).accepted, false);
  assert.equal(scheduler.submit({ kind: 'sha256-benchmark', iterations: 20001, workers: 1 }).accepted, false);
  assert.equal(scheduler.submit({ kind: 'sha256-benchmark', iterations: 10, workers: 5 }).accepted, false);
  assert.equal(scheduler.submit(null).accepted, false);
});

test('scheduler respects the four-slot resource budget and records lifecycle', async () => {
  const gates = [];
  const scheduler = createParallelTaskScheduler({
    executor: async input => {
      const gate = deferred();
      gates.push({ gate, input });
      await gate.promise;
      return { status: 'completed', result: { outputsMatch: true } };
    }
  });
  const first = scheduler.submit({ kind: 'sha256-benchmark', iterations: 10, workers: 3 });
  const second = scheduler.submit({ kind: 'sha256-benchmark', iterations: 10, workers: 2 });
  assert.equal(first.accepted, true);
  assert.equal(second.accepted, true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(gates.length, 1);
  assert.equal(scheduler.status().activeWorkerSlots, 3);
  gates[0].gate.resolve();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(gates.length, 2);
  assert.equal(scheduler.status().activeWorkerSlots, 2);
  gates[1].gate.resolve();
  await scheduler.waitForIdle();
  assert.equal(scheduler.get(first.task.id).status, 'completed');
  assert.equal(scheduler.get(second.task.id).status, 'completed');
  assert.deepEqual(scheduler.eventHistory().map(event => event.event), ['queued', 'started', 'queued', 'completed', 'started', 'completed']);
});

test('scheduler marks executor failures and never reports them as completed', async () => {
  const scheduler = createParallelTaskScheduler({ executor: async () => { throw new Error('worker unavailable'); } });
  const submitted = scheduler.submit({ kind: 'sha256-benchmark', iterations: 5, workers: 1 });
  await scheduler.waitForIdle();
  const task = scheduler.get(submitted.task.id);
  assert.equal(task.status, 'failed');
  assert.equal(task.error, 'worker unavailable');
});

test('scheduler enforces the pending queue limit and exposes its non-persistent local scope', async () => {
  const gate = deferred();
  const scheduler = createParallelTaskScheduler({ executor: async () => gate.promise });
  for (let i = 0; i < 22; i += 1) {
    const result = scheduler.submit({ kind: 'sha256-benchmark', iterations: 5, workers: 4 });
    assert.equal(result.accepted, i < 21);
  }
  assert.equal(scheduler.status().pendingTasks, 20);
  assert.equal(scheduler.status().maxPendingTasks, 20);
  assert.equal(scheduler.status().persistenceEnabled, false);
  assert.equal(scheduler.status().distributedExecutionEnabled, false);
  gate.resolve({ status: 'completed', result: { outputsMatch: true } });
  await scheduler.waitForIdle();
});
