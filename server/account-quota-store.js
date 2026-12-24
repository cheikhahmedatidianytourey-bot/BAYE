import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const TYPES = new Set(['text', 'image', 'video', 'agent']);
const PERIOD = () => new Date().toISOString().slice(0, 7) + '-01';

function normalizeEmail(value) {
  if (typeof value !== 'string') throw Object.assign(new Error('Adresse e-mail invalide.'), { status: 400 });
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw Object.assign(new Error('Adresse e-mail invalide.'), { status: 400 });
  }
  return email;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 200) {
    throw Object.assign(new Error('Le mot de passe doit contenir entre 12 et 200 caractères.'), { status: 400 });
  }
  const salt = crypto.randomBytes(16);
  const derived = await scrypt(password, salt, 64);
  return salt.toString('hex') + ':' + Buffer.from(derived).toString('hex');
}

async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [saltHex, hashHex] = stored.split(':');
  if (!/^[a-f0-9]{32}$/i.test(saltHex || '') || !/^[a-f0-9]{128}$/i.test(hashHex || '')) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = Buffer.from(await scrypt(password, Buffer.from(saltHex, 'hex'), 64));
  return crypto.timingSafeEqual(expected, actual);
}

export function createAccountQuotaStore({ pool } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new TypeError('PostgreSQL pool required.');

  async function register(emailInput, password) {
    const email = normalizeEmail(emailInput);
    const passwordHash = await hashPassword(password);
    try {
      const result = await pool.query(
        `INSERT INTO baye_accounts (token_hash, email, password_hash)
         VALUES ($1, $2, $3) RETURNING id, email, plan_id, created_at`,
        [crypto.randomBytes(32).toString('hex'), email, passwordHash],
      );
      return result.rows[0];
    } catch (error) {
      if (error?.code === '23505') throw Object.assign(new Error('Un compte existe déjà pour cette adresse.'), { status: 409 });
      throw error;
    }
  }

  async function login(emailInput, password) {
    const email = normalizeEmail(emailInput);
    const found = await pool.query(
      'SELECT id, email, password_hash FROM baye_accounts WHERE LOWER(email) = $1 AND disabled_at IS NULL LIMIT 1',
      [email],
    );
    const account = found.rows[0];
    if (!account || !(await verifyPassword(password, account.password_hash))) {
      throw Object.assign(new Error('Identifiants incorrects.'), { status: 401 });
    }
    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO baye_account_sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)',
      [hashToken(token), account.id, expiresAt],
    );
    return { token, expiresAt: expiresAt.toISOString(), account: { id: account.id, email: account.email } };
  }

  async function authenticate(token) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 256) return null;
    const result = await pool.query(
      `SELECT a.id, a.email, a.plan_id FROM baye_account_sessions s
       JOIN baye_accounts a ON a.id = s.account_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW() AND a.disabled_at IS NULL LIMIT 1`,
      [hashToken(token)],
    );
    return result.rows[0] || null;
  }

  async function effectivePlan(accountId) {
    if (typeof accountId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(accountId)) return 'free';
    const result = await pool.query(
      `SELECT s.plan_id
       FROM baye_subscriptions s
       JOIN baye_billing_plans p
         ON p.plan_id = s.plan_id
        AND p.active = TRUE
       WHERE s.account_id = $1
         AND s.plan_id IN ('plus', 'pro', 'ultra')
         AND s.status = 'active'
         AND s.current_period_start IS NOT NULL
         AND s.current_period_start <= NOW()
         AND s.current_period_end IS NOT NULL
         AND s.current_period_end > NOW()
         AND EXISTS (
           SELECT 1 FROM baye_payment_transactions t
           WHERE t.subscription_id = s.id
             AND t.account_id = s.account_id
             AND t.status = 'succeeded'
             AND t.verified_at IS NOT NULL
             AND t.verified_at <= NOW()
             AND t.verified_at >= s.current_period_start
             AND t.amount_minor = s.price_amount_minor
             AND t.currency = s.currency
         )
       ORDER BY s.current_period_end DESC, s.created_at DESC
       LIMIT 1`,
      [accountId],
    );
    return result.rows[0]?.plan_id || 'free';
  }

  async function logout(token) {
    if (typeof token !== 'string' || token.length < 32 || token.length > 256) return false;
    const result = await pool.query('DELETE FROM baye_account_sessions WHERE token_hash = $1', [hashToken(token)]);
    return result.rowCount > 0;
  }

  async function consumeQuota(account, type, limits) {
    if (!account?.id || !TYPES.has(type) || !limits || !Number.isSafeInteger(limits[type]) || limits[type] < 0) {
      return { allowed: false, reason: 'invalid_input' };
    }
    const limit = limits[type];
    const period = PERIOD();
    const result = await pool.query(
      `INSERT INTO baye_usage_ledger (account_id, period_month, usage_type, used)
       SELECT $1, $2::date, $3, 1 WHERE $4 > 0
       ON CONFLICT (account_id, period_month, usage_type)
       DO UPDATE SET used = baye_usage_ledger.used + 1, updated_at = NOW()
       WHERE baye_usage_ledger.used < $4
       RETURNING used`,
      [account.id, period, type, limit],
    );
    if (result.rows.length) {
      const used = Number(result.rows[0].used);
      return { allowed: true, plan: account.plan_id, usageType: type, limit, used, remaining: limit - used, period };
    }
    const current = await pool.query(
      'SELECT used FROM baye_usage_ledger WHERE account_id = $1 AND period_month = $2::date AND usage_type = $3',
      [account.id, period, type],
    );
    const used = Number(current.rows[0]?.used || 0);
    return { allowed: false, reason: limit === 0 ? 'feature_not_included' : 'quota_exceeded',
      plan: account.plan_id, usageType: type, limit, used, remaining: Math.max(0, limit - used), period };
  }

  async function releaseQuota(account, type, period = PERIOD()) {
    if (!account?.id || !TYPES.has(type) || !/^\d{4}-\d{2}-01$/.test(period)) return false;
    const result = await pool.query(
      `UPDATE baye_usage_ledger
       SET used = GREATEST(used - 1, 0), updated_at = NOW()
       WHERE account_id = $1 AND period_month = $2::date AND usage_type = $3 AND used > 0
       RETURNING used`,
      [account.id, period, type],
    );
    return result.rows.length > 0;
  }

  async function usage(account, limits) {
    const period = PERIOD();
    const result = await pool.query(
      'SELECT usage_type, used FROM baye_usage_ledger WHERE account_id = $1 AND period_month = $2::date',
      [account.id, period],
    );
    const usedByType = new Map(result.rows.map((row) => [row.usage_type, Number(row.used)]));
    const usage = {};
    for (const type of TYPES) {
      const used = usedByType.get(type) || 0;
      const limit = limits[type];
      usage[type] = { used, limit, remaining: Math.max(0, limit - used) };
    }
    return { period, plan: account.plan_id, usage };
  }

  return Object.freeze({ register, login, authenticate, effectivePlan, logout, consumeQuota, releaseQuota, usage });
}

export { hashToken, hashPassword, verifyPassword };
