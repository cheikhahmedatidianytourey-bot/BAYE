import { Buffer } from 'node:buffer';
import crypto from 'node:crypto';

const MAX_RESPONSE_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 90000;

export class GigukAdapterError extends Error {
  constructor(message, code, status = 502) {
    super(message);
    this.name = 'GigukAdapterError';
    this.code = code;
    this.status = status;
  }
}

function readConfig(env) {
  const baseUrl = String(env.GIGUK_BASE_URL || '').trim();
  const apiKey = String(env.GIGUK_API_KEY || '').trim();
  if (!baseUrl || apiKey.length < 32) {
    throw new GigukAdapterError(
      'GIGUÉK n’est pas configuré avec une URL et une clé serveur valides.',
      'GIGUK_NOT_CONFIGURED',
      503
    );
  }

  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new GigukAdapterError('L’URL de GIGUÉK est invalide.', 'GIGUK_INVALID_URL', 503);
  }
  if (!['https:', 'http:'].includes(parsed.protocol) ||
      (env.NODE_ENV === 'production' && parsed.protocol !== 'https:') ||
      parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new GigukAdapterError('L’URL de GIGUÉK ne respecte pas les règles de sécurité.', 'GIGUK_INVALID_URL', 503);
  }

  const timeout = Number(env.GIGUK_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  if (!Number.isInteger(timeout) || timeout < 1000 || timeout > 120000) {
    throw new GigukAdapterError('Le délai de GIGUÉK est invalide.', 'GIGUK_INVALID_CONFIG', 503);
  }
  return { endpoint: new URL('/giguk/run', parsed).toString(), apiKey, timeout };
}

export async function runGiguk({
  goal,
  taskType = 'general',
  outputFormat = 'text',
  constraints = [],
  module = 'core',
  env = process.env,
  fetchImpl = fetch
}) {
  if (typeof goal !== 'string' || !goal.trim() || goal.length > 20000) {
    throw new GigukAdapterError('La demande envoyée à GIGUÉK est invalide.', 'GIGUK_INVALID_REQUEST', 400);
  }
  if (!['studio', 'agent', 'conversation', 'academy', 'builder', 'core'].includes(module) ||
      !['general', 'code', 'analysis', 'plan'].includes(taskType) ||
      !['text', 'json'].includes(outputFormat) ||
      !Array.isArray(constraints) || constraints.length > 20 ||
      constraints.some((item) => typeof item !== 'string' || item.length > 500)) {
    throw new GigukAdapterError('Les paramètres envoyés à GIGUÉK sont invalides.', 'GIGUK_INVALID_REQUEST', 400);
  }

  const config = readConfig(env);
  let response;
  try {
    response = await fetchImpl(config.endpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + config.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify({ goal: goal.trim(), taskType, outputFormat, ...(constraints.length ? { constraints } : {}) }),
      signal: AbortSignal.timeout(config.timeout)
    });
  } catch (error) {
    const timeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new GigukAdapterError(
      timeout ? 'Le délai de réponse de GIGUÉK est dépassé.' : 'GIGUÉK est momentanément inaccessible.',
      timeout ? 'GIGUK_TIMEOUT' : 'GIGUK_NETWORK_ERROR',
      timeout ? 504 : 502
    );
  }

  const declaredLength = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    try { await response.body?.cancel(); } catch {}
    throw new GigukAdapterError('La réponse de GIGUÉK dépasse la taille autorisée.', 'GIGUK_RESPONSE_TOO_LARGE', 502);
  }

  let raw;
  try {
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new GigukAdapterError('La réponse de GIGUÉK dépasse la taille autorisée.', 'GIGUK_RESPONSE_TOO_LARGE', 502);
        }
        chunks.push(Buffer.from(value));
      }
      raw = Buffer.concat(chunks, size).toString('utf8');
    } else {
      raw = await response.text();
      if (Buffer.byteLength(raw, 'utf8') > MAX_RESPONSE_BYTES) {
        throw new GigukAdapterError('La réponse de GIGUÉK dépasse la taille autorisée.', 'GIGUK_RESPONSE_TOO_LARGE', 502);
      }
    }
  } catch (error) {
    if (error instanceof GigukAdapterError) throw error;
    throw new GigukAdapterError('La réponse de GIGUÉK est illisible.', 'GIGUK_INVALID_RESPONSE', 502);
  }

  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new GigukAdapterError('GIGUÉK a retourné une réponse non JSON.', 'GIGUK_INVALID_RESPONSE', 502);
  }

  if (!response.ok) {
    const upstreamCode = typeof data?.error?.code === 'string' ? data.error.code : 'UPSTREAM_ERROR';
    const status = response.status === 429 ? 429 : response.status === 503 ? 503 : response.status === 400 ? 422 : 502;
    throw new GigukAdapterError('GIGUÉK n’a pas pu traiter cette demande.', 'GIGUK_' + upstreamCode, status);
  }
  if (data?.ok !== true || typeof data.output !== 'string' || !data.output.trim() || data.output.length > 100000) {
    throw new GigukAdapterError('GIGUÉK a retourné un résultat invalide ou vide.', 'GIGUK_INVALID_RESULT', 502);
  }
  const eventId = crypto.randomUUID();
  const journalEndpoint = new URL('/giguk/journal', config.endpoint).toString();
  const journalBody = {
    event_id: eventId,
    module,
    status: 'completed',
    input_sha256: crypto.createHash('sha256').update(goal.trim(), 'utf8').digest('hex'),
    output_sha256: crypto.createHash('sha256').update(data.output, 'utf8').digest('hex')
  };
  let journalResponse;
  try {
    journalResponse = await fetchImpl(journalEndpoint, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + config.apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json'
      },
      body: JSON.stringify(journalBody),
      signal: AbortSignal.timeout(config.timeout)
    });
  } catch {
    throw new GigukAdapterError('GIGUÉK n’a pas pu confirmer la journalisation durable V044.', 'GIGUK_JOURNAL_UNAVAILABLE', 503);
  }
  let journalPayload;
  try { journalPayload = await journalResponse.json(); }
  catch { throw new GigukAdapterError('La confirmation V044 est illisible.', 'GIGUK_JOURNAL_INVALID_RESPONSE', 502); }
  if (!journalResponse.ok || journalPayload?.ok !== true ||
      !['committed', 'already_committed'].includes(journalPayload?.journal?.status)) {
    throw new GigukAdapterError('La journalisation durable V044 n’est pas confirmée.', 'GIGUK_JOURNAL_NOT_CONFIRMED', 503);
  }

  return {
    output: data.output,
    core: typeof data.core === 'string' ? data.core : 'GIGUÉK',
    version: typeof data.version === 'string' ? data.version : null,
    engine: typeof data.engine === 'string' ? data.engine : null,
    taskType,
    fromCache: data.fromCache === true,
    journal: {
      status: journalPayload.journal.status,
      lotId: journalPayload.journal.lot_id,
      partition: journalPayload.journal.partition
    }
  };
}
