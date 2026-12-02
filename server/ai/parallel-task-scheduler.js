import { randomUUID } from 'node:crypto';
import { runParallelComputeBenchmark } from './parallel-compute-benchmark.js';

const MAX_WORKER_SLOTS = 4;
const MAX_PENDING_TASKS = 20;
const MAX_EVENT_HISTORY = 100;
const MAX_RETAINED_TASKS = 100;
const MAX_ITERATIONS = 20000;

function validateTask(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, error: 'Task must be an object.' };
  }
  if (Object.keys(input).some(key => !['kind', 'iterations', 'workers'].includes(key))) {
    return { valid: false, error: 'Task contains unsupported fields.' };
  }
  if (input.kind !== 'sha256-benchmark') {
    return { valid: false, error: 'Unsupported task kind.' };
  }
  const iterations = input.iterations ?? 4000;
  const workers = input.workers ?? 1;
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    return { valid: false, error: `iterations must be an integer between 1 and ${MAX_ITERATIONS}.` };
  }
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > MAX_WORKER_SLOTS) {
    return { valid: false, error: `workers must be an integer between 1 and ${MAX_WORKER_SLOTS}.` };
  }
  return { valid: true, task: { kind: input.kind, iterations, workers } };
}

export function createParallelTaskScheduler({ executor = runParallelComputeBenchmark } = {}) {
  if (typeof executor !== 'function') throw new TypeError('A task executor function is required.');
  const tasks = new Map();
  const pending = [];
  const events = [];
  const idleWaiters = new Set();
  let activeWorkerSlots = 0;
  let draining = false;

  function record(task, event) {
    events.push({ taskId: task.id, event, status: task.status, at: new Date().toISOString() });
    if (events.length > MAX_EVENT_HISTORY) events.splice(0, events.length - MAX_EVENT_HISTORY);
  }

  function snapshot(task) {
    return task ? { ...task, input: { ...task.input }, result: task.result ? structuredClone(task.result) : null } : null;
  }

  function settleIdle() {
    if (pending.length === 0 && activeWorkerSlots === 0) {
      for (const resolve of idleWaiters) resolve();
      idleWaiters.clear();
    }
  }

  function start(task) {
    activeWorkerSlots += task.input.workers;
    task.status = 'running';
    task.startedAt = new Date().toISOString();
    record(task, 'started');
    Promise.resolve()
      .then(() => executor({ iterations: task.input.iterations, workers: task.input.workers }))
      .then(result => {
        task.result = result;
        task.status = result?.status === 'completed' && result?.result?.outputsMatch === true ? 'completed' : 'failed';
        if (task.status === 'failed') task.error = result?.error || 'Task did not produce a verified matching result.';
      })
      .catch(error => {
        task.status = 'failed';
        task.error = error?.message || 'Task execution failed.';
      })
      .finally(() => {
        task.completedAt = new Date().toISOString();
        activeWorkerSlots -= task.input.workers;
        record(task, task.status);
        drain();
        settleIdle();
      });
  }

  function drain() {
    if (draining) return;
    draining = true;
    try {
      while (pending.length > 0) {
        const next = pending[0];
        if (activeWorkerSlots + next.input.workers > MAX_WORKER_SLOTS) break;
        pending.shift();
        start(next);
      }
    } finally {
      draining = false;
    }
  }

  function pruneRetainedTasks() {
    if (tasks.size < MAX_RETAINED_TASKS) return;
    for (const [id, task] of tasks) {
      if (task.status === 'completed' || task.status === 'failed') tasks.delete(id);
      if (tasks.size < MAX_RETAINED_TASKS) break;
    }
  }

  function submit(input) {
    const checked = validateTask(input);
    if (!checked.valid) return { accepted: false, error: checked.error };
    if (pending.length >= MAX_PENDING_TASKS) {
      return { accepted: false, error: 'Pending task queue is full.' };
    }
    pruneRetainedTasks();
    if (tasks.size >= MAX_RETAINED_TASKS) {
      return { accepted: false, error: 'Task history is full; wait for active tasks to finish.' };
    }
    const now = new Date().toISOString();
    const task = {
      id: randomUUID(),
      input: checked.task,
      status: 'queued',
      createdAt: now,
      startedAt: null,
      completedAt: null,
      result: null,
      error: null
    };
    tasks.set(task.id, task);
    pending.push(task);
    record(task, 'queued');
    drain();
    return { accepted: true, task: snapshot(task) };
  }

  function get(taskId) {
    return snapshot(tasks.get(taskId));
  }

  function list() {
    return [...tasks.values()].map(snapshot);
  }

  function status() {
    return {
      pendingTasks: pending.length,
      activeWorkerSlots,
      maxWorkerSlots: MAX_WORKER_SLOTS,
      maxPendingTasks: MAX_PENDING_TASKS,
      retainedTaskCount: tasks.size,
      maxRetainedTasks: MAX_RETAINED_TASKS,
      executionEnabled: true,
      persistenceEnabled: false,
      distributedExecutionEnabled: false,
      gpuExecutionEnabled: false,
      scope: 'in-memory scheduler for allowlisted local SHA-256 benchmark tasks only'
    };
  }

  function eventHistory() {
    return events.map(event => ({ ...event }));
  }

  function waitForIdle() {
    if (pending.length === 0 && activeWorkerSlots === 0) return Promise.resolve();
    return new Promise(resolve => idleWaiters.add(resolve));
  }

  return { submit, get, list, status, eventHistory, waitForIdle };
}
