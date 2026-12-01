import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('G64 architecture boundary baseline: UI modules are distinct source files', async () => {
  const app = await read('../src/App.jsx');
  for (const moduleName of ['Academy', 'AppBuilder', 'Agent', 'Conversation']) {
    assert.match(app, new RegExp(`import ${moduleName} from './${moduleName}.jsx'`),
      `App shell should import ${moduleName} as a separate module`);
  }
});

test('G64 architecture boundary baseline: gateway and UI are separate code locations', async () => {
  const ui = await read('../src/App.jsx');
  const gateway = await read('../server/index.js');
  assert.match(ui, /fetch\s*\(/);
  assert.match(gateway, /express\s*\(/);
  assert.notEqual(ui, gateway);
});

test('G64 architecture boundary baseline: module endpoints are explicit', async () => {
  const academy = await read('../src/Academy.jsx');
  const builder = await read('../src/AppBuilder.jsx');
  const agent = await read('../src/Agent.jsx');
  const conversation = await read('../src/Conversation.jsx');
  assert.match(academy, /\/api\/academy\/(solve|research)/);
  assert.match(builder, /\/api\/projects\/(generate|build-test)/);
  assert.match(agent, /\/api\/agent/);
  assert.match(conversation, /\/api\/chat/);
});

test('G64 architecture boundary baseline: builder preflight explicitly avoids executing code', async () => {
  const builder = await read('../src/AppBuilder.jsx');
  assert.match(builder, /Aucun code n’a été exécuté|Aucun code n'\s*a été exécuté|prévalidation statique/i);
});
