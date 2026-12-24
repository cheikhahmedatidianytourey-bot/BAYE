export async function requestChat(api, messages, { timeoutMs = 25000, fetchImpl = globalThis.fetch } = {}) {
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchImpl(api + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'La réponse de BAYE est indisponible (HTTP ' + response.status + ').');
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
