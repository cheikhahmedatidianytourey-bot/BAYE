import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('chat uses deterministic local core before requiring a provider', async t => {
  const port = await freePort();
  const env = {
    ...process.env,
    PORT: String(port),
    DATABASE_URL: '',
    BAYE_DATABASE_URL: '',
    AI_API_KEY: '',
    BAYE_GIGUK_ENABLED: 'false'
  };
  const child = spawn(process.execPath, ['server/index.js'], { env, stdio: 'ignore' });
  t.after(() => {
    if (child.exitCode === null) child.kill('SIGTERM');
  });

  const base = 'http://127.0.0.1:' + port;
  let ready = false;
  let lastError = null;
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) throw new Error('Gateway exited before health check: ' + child.exitCode);
    try {
      const response = await fetch(base + '/health');
      if (response.ok) { ready = true; break; }
    } catch (error) { lastError = error; }
    await delay(100);
  }
  assert.equal(ready, true, 'Gateway did not become healthy: ' + String(lastError));

  const greeting = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Bonjour BAYE' }] })
  });
  assert.equal(greeting.status, 200);
  const greetingBody = await greeting.json();
  assert.equal(greetingBody.provider, 'baye-local-core');
  assert.equal(greetingBody.kind, 'greeting');
  assert.equal(greetingBody.conversation.handledLocally, true);

  const calculation = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Calcule (12 + 8) / 4' }] })
  });
  assert.equal(calculation.status, 200);
  const calculationBody = await calculation.json();
  assert.equal(calculationBody.kind, 'calculator');
  assert.match(calculationBody.result, /5/);

  const unsupported = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Rédige une analyse détaillée des marchés mondiaux' }] })
  });
  assert.equal(unsupported.status, 200);
  const unsupportedBody = await unsupported.json();
  assert.equal(unsupportedBody.kind, 'provider_unavailable_fallback');
  assert.equal(unsupportedBody.fallback, true);
  assert.equal(unsupportedBody.generated, false);
});
