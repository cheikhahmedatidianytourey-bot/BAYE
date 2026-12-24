import crypto from 'node:crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDER_ID_RE = /^[a-zA-Z0-9_-]{1,200}$/;
const PLANS = new Set(['pro', 'ultra']);
const STATUSES = new Set(['submitting', 'queued', 'in_progress', 'completed', 'failed', 'unknown']);

function mapJob(row) {
  if (!row) return null;
  return {
    id: row.id,
    accountId: row.account_id,
    type: row.media_type,
    provider: row.provider,
    providerRequestId: row.provider_request_id,
    model: row.model,
    plan: row.plan_id,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export function createMediaJobStore({ pool, idFactory = () => crypto.randomUUID() } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new TypeError('PostgreSQL pool required.');

  async function createPending({ accountId, planId, model }) {
    if (!UUID_RE.test(String(accountId || '')) || !PLANS.has(planId)
      || typeof model !== 'string' || !/^[a-z0-9][a-z0-9./_-]{1,120}$/i.test(model)) {
      throw new TypeError('Valid account, paid plan and model are required.');
    }
    const id = idFactory();
    if (!UUID_RE.test(id)) throw new TypeError('Job id factory must return a UUID.');
    const result = await pool.query(
      `INSERT INTO baye_media_jobs
       (id, account_id, media_type, provider, model, plan_id, status)
       VALUES ($1,$2,'video','fal',$3,$4,'submitting')
       RETURNING id, account_id, media_type, provider, provider_request_id, model, plan_id, status, created_at, updated_at`,
      [id, accountId, model, planId],
    );
    return mapJob(result.rows[0]);
  }

  async function attachProviderRequest({ jobId, accountId, requestId }) {
    if (!UUID_RE.test(String(jobId || '')) || !UUID_RE.test(String(accountId || ''))
      || !PROVIDER_ID_RE.test(String(requestId || ''))) return null;
    const result = await pool.query(
      `UPDATE baye_media_jobs SET provider_request_id = $3, status = 'queued', updated_at = NOW()
       WHERE id = $1 AND account_id = $2 AND status = 'submitting'
       RETURNING id, account_id, media_type, provider, provider_request_id, model, plan_id, status, created_at, updated_at`,
      [jobId, accountId, requestId],
    );
    return mapJob(result.rows[0]);
  }

  async function getOwned({ jobId, accountId }) {
    if (!UUID_RE.test(String(jobId || '')) || !UUID_RE.test(String(accountId || ''))) return null;
    const result = await pool.query(
      `SELECT id, account_id, media_type, provider, provider_request_id, model, plan_id, status, created_at, updated_at
       FROM baye_media_jobs WHERE id = $1 AND account_id = $2 LIMIT 1`,
      [jobId, accountId],
    );
    return mapJob(result.rows[0]);
  }

  async function listRecentOwned({ accountId, limit = 20 }) {
    if (!UUID_RE.test(String(accountId || ''))) return [];
    const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 50)) : 20;
    const result = await pool.query(
      `SELECT id, account_id, media_type, provider, provider_request_id, model, plan_id, status, created_at, updated_at
       FROM baye_media_jobs
       WHERE account_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [accountId, safeLimit],
    );
    return result.rows.map(mapJob);
  }

  async function updateStatus({ jobId, accountId, status }) {
    if (!UUID_RE.test(String(jobId || '')) || !UUID_RE.test(String(accountId || '')) || !STATUSES.has(status)) return null;
    const result = await pool.query(
      `UPDATE baye_media_jobs SET status = $3, updated_at = NOW()
       WHERE id = $1 AND account_id = $2
         AND (
           status = $3
           OR (status = 'submitting' AND $3 IN ('queued', 'failed', 'unknown'))
           OR (status = 'queued' AND $3 IN ('in_progress', 'completed', 'failed', 'unknown'))
           OR (status = 'in_progress' AND $3 IN ('completed', 'failed', 'unknown'))
           OR (status = 'unknown' AND $3 IN ('queued', 'in_progress', 'completed', 'failed'))
         )
       RETURNING id, account_id, media_type, provider, provider_request_id, model, plan_id, status, created_at, updated_at`,
      [jobId, accountId, status],
    );
    return mapJob(result.rows[0]);
  }

  return Object.freeze({ createPending, attachProviderRequest, getOwned, listRecentOwned, updateStatus });
}
