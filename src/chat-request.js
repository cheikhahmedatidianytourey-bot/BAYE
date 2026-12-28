export async function requestChat(api, messages, { timeoutMs, fetchImpl = globalThis.fetch, kind = null, accountSessionToken } = {}) {
  const containsImages = messages.some(message => Array.isArray(message?.content) && message.content.some(part => part?.type === 'image_url'));
  const effectiveTimeoutMs = Number.isSafeInteger(timeoutMs) ? timeoutMs : (containsImages ? 90000 : 25000);
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, effectiveTimeoutMs);

  try {
    const payload = { messages };
    if (typeof kind === 'string' && kind.trim()) payload.kind = kind;
    const headers = { 'Content-Type': 'application/json' };
    // Reuse the account session already established by BAYE Profile.
    // Without a session, the existing public/free quota path remains unchanged.
    try {
      const token = accountSessionToken === undefined
        ? globalThis.sessionStorage?.getItem('baye.account.session')
        : accountSessionToken;
      if (typeof token === 'string' && token.trim()) headers.Authorization = 'Bearer ' + token;
    } catch {
      // Storage can be unavailable in restricted browser contexts; continue as guest.
    }
    const response = await fetchImpl(api + '/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'La réponse de BAYE est indisponible (HTTP ' + response.status + ').');
      error.status = response.status;
      if (typeof data.code === 'string') error.code = data.code;
      if (data.qualityEvaluation && typeof data.qualityEvaluation === 'object') {
        error.qualityEvaluation = data.qualityEvaluation;
      }
      throw error;
    }
    if (typeof data.result !== 'string' || !data.result.trim()) {
      throw new Error('BAYE a retourné une réponse vide.');
    }
    return data;
  } catch (error) {
    if (timedOut || error?.name === 'AbortError') {
      throw new Error('Le serveur BAYE met trop de temps à répondre. Vérifie ta connexion puis réessaie. Ton message est conservé.');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
