import test from 'node:test';
import assert from 'node:assert/strict';
import {requestChat} from '../src/chat-request.js';

async function invokeWithStorage(storage) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage });
  let captured;
  try {
    await requestChat('https://baye.example', [{role:'user',content:'Bonjour'}], {
      fetchImpl: async (_url, options) => {
        captured = options;
        return {ok:true,json:async()=>({result:'Bonjour'})};
      }
    });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else delete globalThis.sessionStorage;
  }
  return captured;
}

test('chat request forwards an existing BAYE account session for account-based quotas', async () => {
  const options = await invokeWithStorage({getItem:key=>key==='baye.account.session'?'session-token':'other'});
  assert.equal(options.headers.Authorization, 'Bearer session-token');
});

test('chat request remains compatible with guests when no account session exists', async () => {
  const options = await invokeWithStorage({getItem:()=>null});
  assert.equal(Object.hasOwn(options.headers, 'Authorization'), false);
});

test('chat request safely falls back to guest mode when browser storage is blocked', async () => {
  const options = await invokeWithStorage({getItem(){throw new Error('storage blocked')}});
  assert.equal(Object.hasOwn(options.headers, 'Authorization'), false);
});


test('chat request can keep the original account token if session storage changes mid-send', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => 'new-account-token' } });
  let authorization;
  try {
    await requestChat('https://baye.example', [{ role: 'user', content: 'Bonjour' }], {
      accountSessionToken: 'original-account-token',
      fetchImpl: async (_url, options) => {
        authorization = options.headers.Authorization;
        return { ok: true, json: async () => ({ result: 'Bonjour' }) };
      },
    });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else delete globalThis.sessionStorage;
  }
  assert.equal(authorization, 'Bearer original-account-token');
});

test('chat request can explicitly remain unauthenticated when a session appears after send starts', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: () => 'new-account-token' } });
  let authorization;
  try {
    await requestChat('https://baye.example', [{ role: 'user', content: 'Bonjour' }], {
      accountSessionToken: null,
      fetchImpl: async (_url, options) => {
        authorization = options.headers.Authorization;
        return { ok: true, json: async () => ({ result: 'Bonjour' }) };
      },
    });
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else delete globalThis.sessionStorage;
  }
  assert.equal(Object.hasOwn({ Authorization: authorization }, 'Authorization') && authorization, undefined);
});
