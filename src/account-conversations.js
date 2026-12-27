function accountToken() {
  try {
    const token = globalThis.sessionStorage?.getItem('baye.account.session');
    return typeof token === 'string' && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

async function conversationRequest(api, path, { method = 'GET', body, fetchImpl = globalThis.fetch, sessionToken } = {}) {
  const token = sessionToken === undefined ? accountToken() : sessionToken;
  if (!token) return { authenticated: false, data: null };
  const headers = { Authorization: 'Bearer ' + token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetchImpl(api + '/api/conversations' + path, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Historique BAYE indisponible (HTTP ' + response.status + ').');
  return { authenticated: true, data };
}

export async function listAccountConversations(api, options = {}) {
  const result = await conversationRequest(api, '?limit=50', options);
  return result.authenticated
    ? { authenticated: true, conversations: Array.isArray(result.data.conversations) ? result.data.conversations : [] }
    : { authenticated: false, conversations: [] };
}

export async function createAccountConversation(api, module = 'global', options = {}) {
  const result = await conversationRequest(api, '', { ...options, method: 'POST', body: { module } });
  if (!result.authenticated) return null;
  if (!result.data.conversation?.id) throw new Error('Identifiant de conversation absent.');
  return result.data.conversation;
}

export async function getAccountConversation(api, id, options = {}) {
  if (typeof id !== 'string' || !id) throw new TypeError('Identifiant de conversation requis.');
  const limit = Number.isSafeInteger(options.limit) ? Math.max(1, Math.min(50, options.limit)) : 16;
  const before = Number.isSafeInteger(options.before) && options.before > 0 ? options.before : null;
  const query = new URLSearchParams({ limit: String(limit) });
  if (before !== null) query.set('before', String(before));
  const result = await conversationRequest(api, '/' + encodeURIComponent(id) + '?' + query.toString(), options);
  return result.authenticated ? result.data.conversation || null : null;
}

export async function appendAccountConversation(api, id, messages, options = {}) {
  if (typeof id !== 'string' || !id) throw new TypeError('Identifiant de conversation requis.');
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > 16) {
    throw new TypeError('Lot de messages invalide.');
  }
  const result = await conversationRequest(api, '/' + encodeURIComponent(id) + '/messages', {
    ...options,
    method: 'POST',
    body: { messages },
  });
  return result.authenticated ? result.data.conversation || null : null;
}

export async function deleteAccountConversation(api, id, options = {}) {
  if (typeof id !== 'string' || !id) throw new TypeError('Identifiant de conversation requis.');
  const result = await conversationRequest(api, '/' + encodeURIComponent(id), {
    ...options,
    method: 'DELETE',
  });
  return result.authenticated && result.data.deleted === true;
}

export function hasAccountConversationSession() {
  return Boolean(accountToken());
}

// Ephemeral comparison only; the token is never persisted by this module.
export function getAccountConversationSessionToken() {
  return accountToken();
}
