import crypto from 'node:crypto';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PROVIDER_ID_RE = /^[a-zA-Z0-9_-]{1,200}$/;
const PLANS = new Set(['pro', 'ultra']);
const IDEMPOTENCY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const JOB_COLUMNS = 'id, account_id, media_type, provider, provider_request_id, model, plan_id, status, created_at, updated_at';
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

  async function reserveIdempotentPending({ accountId, planId, model, idempotencyKey, prompt, imageUrl = null, videoLimit }) {
    if (!UUID_RE.test(String(accountId || '')) || !PLANS.has(planId)
      || !IDEMPOTENCY_RE.test(String(idempotencyKey || ''))
      || typeof model !== 'string' || !/^[a-z0-9][a-z0-9./_-]{1,120}$/i.test(model)
      || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 2048
      || (imageUrl !== null && (typeof imageUrl !== 'string' || imageUrl.length > 2048))
      || !Number.isSafeInteger(videoLimit) || videoLimit < 1) {
      throw new TypeError('Valid account, plan, idempotency key, payload and quota are required.');
    }
    const payloadHash = crypto.createHash('sha256')
      .update(JSON.stringify({ model, prompt: prompt.trim(), image_url: imageUrl }), 'utf8').digest('hex');
    const client = await pool.connect();
    const id = idFactory();
    if (!UUID_RE.test(id)) { client.release(); throw new TypeError('Job id factory must return a UUID.'); }
    const period = new Date().toISOString().slice(0, 7) + '-01';
    try {
      await client.query('BEGIN');
      const inserted = await client.query(
        `INSERT INTO baye_media_jobs
         (id, account_id, media_type, provider, model, plan_id, status, idempotency_key, payload_sha256, period_month)
         VALUES ($1,$2,'video','fal',$3,$4,'submitting',$5,$6,$7)
         ON CONFLICT (account_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
         RETURNING ${JOB_COLUMNS}`,
        [id, accountId, model, planId, idempotencyKey, payloadHash, period],
      );
      if (!inserted.rows.length) {
        const existing = await client.query(
          `SELECT ${JOB_COLUMNS}, payload_sha256 FROM baye_media_jobs
           WHERE account_id = $1 AND idempotency_key = $2 FOR UPDATE`,
          [accountId, idempotencyKey],
        );
        const row = existing.rows[0];
        if (!row) throw new Error('Idempotency reservation disappeared.');
        await client.query('COMMIT');
        return { outcome: row.payload_sha256 === payloadHash ? 'duplicate' : 'conflict', job: mapJob(row) };
      }
      const quota = await client.query(
        `INSERT INTO baye_usage_ledger (account_id, period_month, usage_type, used)
         SELECT $1, $2::date, 'video', 1 WHERE $3 > 0
         ON CONFLICT (account_id, period_month, usage_type)
         DO UPDATE SET used = baye_usage_ledger.used + 1, updated_at = NOW()
         WHERE baye_usage_ledger.used < $3
         RETURNING used`,
        [accountId, period, videoLimit],
      );
      if (!quota.rows.length) {
        const current = await client.query(
          `SELECT used FROM baye_usage_ledger
           WHERE account_id = $1 AND period_month = $2::date AND usage_type = 'video'`,
          [accountId, period],
        );
        const used = Number(current.rows[0]?.used || 0);
        await client.query('ROLLBACK');
        return { outcome: 'quota_exceeded', quota: { allowed: false, reason: 'quota_exceeded',
          plan: planId, usageType: 'video', limit: videoLimit, used,
          remaining: Math.max(0, videoLimit - used), period } };
      }
      await client.query('COMMIT');
      return { outcome: 'created', job: mapJob(inserted.rows[0]),
        quota: { allowed: true, plan: planId, usageType: 'video', limit: videoLimit,
          used: Number(quota.rows[0].used), remaining: videoLimit - Number(quota.rows[0].used), period } };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function releaseQuotaForJob({ jobId, accountId }) {
    if (!UUID_RE.test(String(jobId || '')) || !UUID_RE.test(String(accountId || ''))) return false;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await client.query(
        `UPDATE baye_media_jobs SET quota_refunded = TRUE, updated_at = NOW()
         WHERE id = $1 AND account_id = $2 AND quota_refunded = FALSE
           AND status = 'failed' RETURNING id, period_month`,
        [jobId, accountId],
      );
      if (!locked.rows.length) { await client.query('COMMIT'); return false; }
      await client.query(
        `UPDATE baye_usage_ledger SET used = GREATEST(used - 1, 0), updated_at = NOW()
         WHERE account_id = $1 AND period_month = $2::date AND usage_type = 'video' AND used > 0`,
        [accountId, locked.rows[0].period_month],
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch {}
      throw error;
    } finally { client.release(); }
  }

  async function attachProviderRequest({ jobId, accountId, requestId }) {
    if (!UUID_RE.test(String(jobId || '')) || !UUID_RE.test(String(accountId || ''))
      || !PROVIDER_ID_RE.test(String(requestId || ''))) return null;
    const result = await pool.query(
      `UPDATE baye_media_jobs
       SET provider_request_id = $3,
           status = CASE WHEN status = 'submitting' THEN 'queued' ELSE status END,
           updated_at = NOW()
       WHERE id = $1 AND account_id = $2
         AND status IN ('submitting', 'unknown')
         AND (provider_request_id IS NULL OR provider_request_id = $3)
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

  return Object.freeze({ createPending, reserveIdempotentPending, releaseQuotaForJob, attachProviderRequest, getOwned, listRecentOwned, updateStatus });
}
