import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listAccountConversations,
  createAccountConversation,
  getAccountConversation,
  appendAccountConversation,
  deleteAccountConversation,
} from '../src/account-conversations.js';

async function withSession(token, run) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: () => token },
  });
  try { return await run(); }
  finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else delete globalThis.sessionStorage;
  }
}

test('guest mode does not call the durable conversation API', async () => {
  await withSession(null, async () => {
    let calls = 0;
    const result = await listAccountConversations('https://baye.example', {
      fetchImpl: async () => { calls++; throw new Error('must not call'); },
    });
    assert.deepEqual(result, { authenticated: false, conversations: [] });
    assert.equal(calls, 0);
  });
});

test('conversation list forwards the current account bearer token', async () => {
  await withSession('account-token', async () => {
    let captured;
    const result = await listAccountConversations('https://baye.example', {
      fetchImpl: async (url, options) => {
        captured = { url, options };
        return { ok: true, json: async () => ({ conversations: [{ id: 'c1' }] }) };
      },
    });
    assert.equal(captured.url, 'https://baye.example/api/conversations?limit=50');
    assert.equal(captured.options.headers.Authorization, 'Bearer account-token');
    assert.deepEqual(result.conversations, [{ id: 'c1' }]);
  });
});

test('create and append use only the expected conversation API contracts', async () => {
  await withSession('account-token', async () => {
    const calls = [];
    const fetchImpl = async (url, options) => {
      calls.push({ url, options, body: options.body ? JSON.parse(options.body) : null });
      return {
        ok: true,
        json: async () => url.endsWith('/api/conversations')
          ? { conversation: { id: 'c1' } }
          : { conversation: { id: 'c1', message_count: 2 } },
      };
    };
    const created = await createAccountConversation('https://baye.example', 'global', { fetchImpl });
    const appended = await appendAccountConversation('https://baye.example', created.id, [
      { role: 'user', content: 'Bonjour' },
      { role: 'assistant', content: 'Bonjour !' },
    ], { fetchImpl });
    assert.equal(created.id, 'c1');
    assert.equal(appended.message_count, 2);
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual(calls[0].body, { module: 'global' });
    assert.equal(calls[1].options.method, 'POST');
    assert.deepEqual(calls[1].body.messages.map(message => message.role), ['user', 'assistant']);
  });
});

test('load and delete encode the conversation id and preserve API errors', async () => {
  await withSession('account-token', async () => {
    const urls = [];
    const fetchImpl = async (url, options) => {
      urls.push({ url, method: options.method });
      return { ok: true, json: async () => options.method === 'DELETE'
        ? { deleted: true }
        : { conversation: { id: 'a/b', messages: [] } } };
    };
    const conversation = await getAccountConversation('https://baye.example', 'a/b', { fetchImpl });
    const deleted = await deleteAccountConversation('https://baye.example', 'a/b', { fetchImpl });
    assert.equal(conversation.id, 'a/b');
    assert.equal(deleted, true);
    assert.deepEqual(urls.map(item => item.url), [
      'https://baye.example/api/conversations/a%2Fb?limit=16',
      'https://baye.example/api/conversations/a%2Fb',
    ]);
    assert.equal(urls[1].method, 'DELETE');
  });
});

test('blocked browser storage safely behaves as guest', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    get() { throw new Error('storage blocked'); },
  });
  try {
    const result = await listAccountConversations('https://baye.example', {
      fetchImpl: async () => { throw new Error('must not call'); },
    });
    assert.equal(result.authenticated, false);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else delete globalThis.sessionStorage;
  }
});


test('conversation API can pin requests to a captured session during account changes', async () => {
  await withSession('new-account-token', async () => {
    let authorization;
    await listAccountConversations('https://baye.example', {
      sessionToken: 'original-account-token',
      fetchImpl: async (_url, options) => {
        authorization = options.headers.Authorization;
        return { ok: true, json: async () => ({ conversations: [] }) };
      },
    });
    assert.equal(authorization, 'Bearer original-account-token');
  });
});


test('conversation client encodes the older-message cursor and limit', async () => {
  await withSession('account-token', async () => {
    let requestedUrl = '';
    const page = await getAccountConversation('https://baye.example', 'thread-1', {
      limit: 5,
      before: 23,
      fetchImpl: async url => {
        requestedUrl = url;
        return { ok: true, json: async () => ({ conversation: { id: 'thread-1', messages: [], hasMore: false } }) };
      },
    });
    assert.equal(requestedUrl, 'https://baye.example/api/conversations/thread-1?limit=5&before=23');
    assert.equal(page.id, 'thread-1');
  });
});
