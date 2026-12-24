import { readJsonLimited } from './bounded-json.js';

const MAX_PROVIDER_RESPONSE_BYTES = 5 * 1024 * 1024;
const FALLBACK_ELIGIBLE_STATUSES = new Set([429, 502, 503, 504]);
const IMAGE_DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export class AIProviderError extends Error {
  constructor(code, message, { status = null, provider = null, retryAfterMs = null, attempts = [] } = {}) {
    super(message);
    this.name = 'AIProviderError';
    this.code = code;
    this.status = status;
    this.provider = provider;
    this.retryAfterMs = retryAfterMs;
    this.attempts = attempts;
  }
}

function normalizeEndpoint(value) {
  const raw = String(value || '').trim().replace(/\/$/, '');
  if (!raw) return '';
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error('AI provider endpoint is invalid'); }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !parsed.hostname) {
    throw new Error('AI provider endpoint must be a credential-free HTTPS URL');
  }
  return raw.endsWith('/chat/completions') ? raw : raw + '/chat/completions';
}

async function discardResponse(response) {
  try { await response.body?.cancel?.(); } catch {}
}

function retryAfterMilliseconds(response) {
  const value = response.headers?.get?.('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(300000, Math.round(seconds * 1000));
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return null;
  return Math.min(300000, Math.max(0, date - Date.now()));
}

function providerHttpError(provider, response) {
  const status = response.status;
  const retryAfterMs = status === 429 ? retryAfterMilliseconds(response) : null;
  if (status === 401 || status === 403) {
    return new AIProviderError('AI_PROVIDER_AUTH_FAILED', 'The configured AI provider rejected authentication or access.', { status, provider });
  }
  if (status === 400 || status === 404 || status === 422) {
    return new AIProviderError('AI_PROVIDER_REQUEST_REJECTED', 'The AI provider rejected the request or endpoint.', { status, provider });
  }
  if (status === 429) {
    return new AIProviderError('AI_PROVIDER_RATE_LIMITED', 'The AI provider rate limit was reached.', { status, provider, retryAfterMs });
  }
  if (status === 408 || status >= 500) {
    return new AIProviderError('AI_PROVIDER_UNAVAILABLE', 'The AI provider is temporarily unavailable.', { status, provider });
  }
  return new AIProviderError('AI_PROVIDER_HTTP_ERROR', 'The AI provider returned an unsuccessful HTTP response.', { status, provider });
}

function validateProviderMessageContent(content) {
  if (typeof content === 'string') return content.length <= 100000;
  if (!Array.isArray(content) || content.length < 1 || content.length > 6) return false;
  let totalImageChars = 0;
  let textCount = 0;
  let imageCount = 0;
  for (const part of content) {
    if (!part || typeof part !== 'object' || Array.isArray(part)) return false;
    if (part.type === 'text') {
      textCount++;
      if (textCount > 1 || typeof part.text !== 'string' || part.text.length > 6000) return false;
      continue;
    }
    if (part.type === 'image_url' && part.image_url && typeof part.image_url.url === 'string') {
      imageCount++;
      totalImageChars += part.image_url.url.length;
      if (imageCount > 5 || part.image_url.url.length > 1_400_000 ||
          totalImageChars > 6_500_000 || !IMAGE_DATA_URL.test(part.image_url.url)) return false;
      continue;
    }
    return false;
  }
  return imageCount > 0;
}

function validateRequestOptions(messages, max_tokens, temperature, timeoutMs) {
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 100) {
    throw new Error('AI messages must be a non-empty array with at most 100 entries');
  }
  for (const message of messages) {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) ||
        !validateProviderMessageContent(message.content)) {
      throw new Error('AI message format is invalid');
    }
  }
  if (!Number.isSafeInteger(max_tokens) || max_tokens < 1 || max_tokens > 100000) {
    throw new Error('AI max_tokens is outside the supported range');
  }
  if (typeof temperature !== 'number' || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) {
    throw new Error('AI temperature is outside the supported range');
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 180000) {
    throw new Error('AI timeout is outside the supported range');
  }
}

function isTimeoutError(error) {
  return error?.name === 'AbortError' || error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT';
}

async function readProviderJsonLimited(response) {
  return readJsonLimited(response, MAX_PROVIDER_RESPONSE_BYTES);
}

export function buildAIProviderChain(primary, env = process.env) {
  const chain = [];
  if (primary?.key && primary?.endpoint && primary?.model) {
    chain.push({ id: 'primary', key: primary.key, endpoint: normalizeEndpoint(primary.endpoint), model: primary.model });
  }
  // Failover is opt-in: no hidden provider, no surprise paid fallback.
  if (env.AI_FALLBACK_API_KEY && env.AI_FALLBACK_API_BASE_URL && env.AI_FALLBACK_MODEL) {
    chain.push({
      id: 'fallback',
      key: env.AI_FALLBACK_API_KEY,
      endpoint: normalizeEndpoint(env.AI_FALLBACK_API_BASE_URL),
      model: env.AI_FALLBACK_MODEL
    });
  }
  return chain;
}

export async function requestAICompletion({
  primary, env = process.env, messages, max_tokens = 4096, temperature = 0.4,
  fetchImpl = fetch, timeoutMs = 90000
}) {
  validateRequestOptions(messages, max_tokens, temperature, timeoutMs);
  const providers = buildAIProviderChain(primary, env);
  if (!providers.length) {
    throw new AIProviderError('AI_PROVIDER_NOT_CONFIGURED', 'AI provider is not configured');
  }

  const attempts = [];
  for (let index = 0; index < providers.length; index++) {
    const provider = providers[index];
    let response;
    try {
      response = await fetchImpl(provider.endpoint, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + provider.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: provider.model, messages, max_tokens, temperature }),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      const timeout = isTimeoutError(error);
      attempts.push({ provider: provider.id, code: timeout ? 'timeout_ambiguous' : 'network_error_ambiguous' });
      throw new AIProviderError(
        timeout ? 'AI_PROVIDER_TIMEOUT' : 'AI_PROVIDER_NETWORK_ERROR',
        timeout ? 'The AI provider request timed out; completion status is unknown.' : 'The AI provider connection failed; completion status is unknown.',
        { provider: provider.id, attempts }
      );
    }

    if (!response.ok) {
      await discardResponse(response);
      const failure = providerHttpError(provider.id, response);
      attempts.push({ provider: provider.id, status: response.status, code: failure.code, retryAfterMs: failure.retryAfterMs });
      const hasExplicitFallback = index + 1 < providers.length;
      if (hasExplicitFallback && FALLBACK_ELIGIBLE_STATUSES.has(response.status)) continue;
      failure.attempts = attempts;
      throw failure;
    }

    const declaredLength = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PROVIDER_RESPONSE_BYTES) {
      await discardResponse(response);
      attempts.push({ provider: provider.id, code: 'response_too_large' });
      throw new AIProviderError('AI_PROVIDER_INVALID_RESPONSE', 'The AI provider response exceeded the allowed size.', { provider: provider.id, attempts });
    }

    let data;
    try {
      data = await readProviderJsonLimited(response);
    } catch (_error) {
      attempts.push({ provider: provider.id, code: 'invalid_json_or_response_size' });
      throw new AIProviderError('AI_PROVIDER_INVALID_RESPONSE', 'The AI provider returned an invalid or oversized response.', { provider: provider.id, attempts });
    }

    const choice = data?.choices?.[0];
    const piece = choice?.message?.content;
    if (typeof piece !== 'string' || !piece.trim()) {
      attempts.push({ provider: provider.id, code: 'empty_response' });
      throw new AIProviderError('AI_PROVIDER_EMPTY_RESPONSE', 'The AI provider returned an empty response.', { provider: provider.id, attempts });
    }
    return { piece, finishReason: choice.finish_reason || 'stop', providerId: provider.id, model: provider.model };
  }

  throw new AIProviderError('AI_ALL_PROVIDERS_FAILED', 'All explicitly configured AI providers were unavailable.', { attempts });
}

export function getAIProviderErrorResponse(error) {
  const mappings = {
    AI_PROVIDER_NOT_CONFIGURED: { status: 503, message: 'Le moteur IA n’est pas configuré.' },
    AI_PROVIDER_AUTH_FAILED: { status: 502, message: 'Le fournisseur IA configuré a refusé l’accès. La configuration doit être vérifiée.' },
    AI_PROVIDER_REQUEST_REJECTED: { status: 422, message: 'Le fournisseur IA a rejeté cette demande.' },
    AI_PROVIDER_RATE_LIMITED: { status: 429, message: 'Le fournisseur IA applique une limite temporaire. Réessaie après le délai indiqué.' },
    AI_PROVIDER_UNAVAILABLE: { status: 503, message: 'Le fournisseur IA est temporairement indisponible.' },
    AI_PROVIDER_TIMEOUT: { status: 504, message: 'Le délai de réponse du fournisseur IA est dépassé. Le résultat de la demande est inconnu.' },
    AI_PROVIDER_NETWORK_ERROR: { status: 502, message: 'La connexion au fournisseur IA a échoué. Le résultat de la demande est inconnu.' },
    AI_PROVIDER_INVALID_RESPONSE: { status: 502, message: 'Le fournisseur IA a retourné une réponse invalide.' },
    AI_PROVIDER_EMPTY_RESPONSE: { status: 502, message: 'Le fournisseur IA a retourné une réponse vide.' },
    AI_ALL_PROVIDERS_FAILED: { status: 503, message: 'Les fournisseurs IA explicitement configurés sont indisponibles.' }
  };
  const mapped = mappings[error?.code];
  if (!mapped) return null;
  const retryAfterSeconds = Number.isFinite(error.retryAfterMs)
    ? Math.ceil(error.retryAfterMs / 1000)
    : null;
  return {
    status: mapped.status,
    retryAfterSeconds,
    body: {
      code: error.code,
      error: mapped.message,
      retry_after_seconds: retryAfterSeconds
    }
  };
}

export function getAIProviderStatus(env = process.env) {
  return {
    primaryConfigured: Boolean(env.AI_API_KEY),
    fallbackConfigured: Boolean(env.AI_FALLBACK_API_KEY && env.AI_FALLBACK_API_BASE_URL && env.AI_FALLBACK_MODEL),
    fallbackPolicy: 'explicit_opt_in_only'
  };
}
