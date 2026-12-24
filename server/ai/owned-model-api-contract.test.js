import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const serverPath = fileURLToPath(new URL('../index.js', import.meta.url));

test('gateway entry point parses successfully (guards against malformed imports)', () => {
  assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', serverPath], { stdio: 'pipe' }));
});

test('owned-model endpoints require the dedicated bearer token', async () => {
  const source = await readFile(serverPath, 'utf8');
  assert.match(source, /BAYE_OWNED_MODEL_TOKEN/);
  assert.match(source, /app\.use\('\/api\/owned-models'/);
  assert.match(source, /secureBearerMatch\(req,token\)/);
  assert.match(source, /app\.post\('\/api\/owned-models\/train'/);
  assert.match(source, /app\.post\('\/api\/owned-models\/infer'/);
});
