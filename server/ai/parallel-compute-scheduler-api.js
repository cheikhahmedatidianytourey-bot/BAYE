import express from 'express';
import crypto from 'node:crypto';
import { createParallelTaskScheduler } from './parallel-task-scheduler.js';
import { inspectLocalComputeResources } from './local-compute-resources.js';

function matchesBearerToken(req, token) {
  if (typeof token !== 'string' || token.length < 32) return false;
  const supplied = req.get('authorization') || '';
  const expected = 'Bearer ' + token;
  return supplied.length === expected.length
    && crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

export function createParallelComputeSchedulerRouter({
  scheduler = createParallelTaskScheduler(),
  getToken = () => process.env.BAYE_TASK_QUEUE_TOKEN
} = {}) {
  if (!scheduler || typeof scheduler.status !== 'function'
    || typeof scheduler.submit !== 'function' || typeof scheduler.get !== 'function') {
    throw new TypeError('A compatible parallel task scheduler is required.');
  }
  if (typeof getToken !== 'function') throw new TypeError('getToken must be a function.');

  const router = express.Router();

  function requireToken(req, res, next) {
    const token = getToken();
    if (typeof token !== 'string' || token.length < 32) {
      return res.status(503).json({
        error: 'Parallel compute API is disabled until a secure access token is configured.'
      });
    }
    if (!matchesBearerToken(req, token)) return res.status(401).json({ error: 'Unauthorized' });
    next();
  }

  router.get('/resources', requireToken, (_req, res) => {
    try {
      return res.json(inspectLocalComputeResources());
    } catch (_error) {
      return res.status(503).json({ error: 'Local compute resources are unavailable.' });
    }
  });

  router.get('/status', requireToken, (_req, res) => {
    const token = getToken();
    return res.json({
      ...scheduler.status(),
      apiAuthenticationRequired: true,
      apiSubmissionEnabled: typeof token === 'string' && token.length >= 32
    });
  });

  router.post('/tasks', requireToken, (req, res) => {
    const result = scheduler.submit(req.body);
    if (!result.accepted) {
      const capacityError = result.error === 'Pending task queue is full.'
        || result.error === 'Task history is full; wait for active tasks to finish.';
      return res.status(capacityError ? 503 : 400).json(result);
    }
    return res.status(201).json(result);
  });

  router.get('/tasks/:id', requireToken, (req, res) => {
    const task = scheduler.get(req.params.id);
    if (!task) return res.status(404).json({ error: 'Task not found.' });
    return res.json({ task });
  });

  return router;
}
