import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const conversation = await readFile(new URL('../src/Conversation.jsx', import.meta.url), 'utf8');
const academy = await readFile(new URL('../src/Academy.jsx', import.meta.url), 'utf8');
const agent = await readFile(new URL('../src/Agent.jsx', import.meta.url), 'utf8');
const builder = await readFile(new URL('../src/AppBuilder.jsx', import.meta.url), 'utf8');
const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');
const router = await readFile(new URL('../server/global-capability-router.js', import.meta.url), 'utf8');

test('chat route exposes module handoffs without starting module execution', () => {
  assert.match(server, /resolveGlobalCapability\(userPrompt/);
  assert.match(server, /kind:'global_module_handoff'/);
  assert.match(server, /executionStarted:false/);
  assert.match(server, /capability:\{id:handoff\.id,status:handoff\.status,executionStarted:false\}/);
  assert.match(router, /requiresUserAction: true/);
});

test('BAYE Global displays and invokes explicit handoff actions', () => {
  assert.match(conversation, /handoff:data\.handoff\|\|null/);
  assert.match(conversation, /onOpenModule\?\.\(message\.handoff\)/);
  assert.match(app, /onOpenModule=\{openGlobalModule\}/);
  assert.match(app, /setTab\(handoff\.target\)/);
});

test('specialized modules accept a prompt forwarded from global chat', () => {
  assert.match(app, /<Academy initialPrompt=\{modulePrompt\}\s*\/>/);
  assert.match(app, /<Agent initialPrompt=\{modulePrompt\}\s*\/>/);
  assert.match(app, /<AppBuilder initialPrompt=\{modulePrompt\}\s*\/>/);
  assert.match(academy, /useEffect\(\(\) => \{/);
  assert.match(agent, /useEffect\(\(\) => \{/);
  assert.match(builder, /useEffect\(\(\)=>\{/);
});

test('router uses explicit lexical matches and never auto-executes a handoff', () => {
  assert.match(router, /routesExecuteAutomatically: false/);
  assert.match(router, /executionStarted: false/);
  assert.match(router, /requiresUserAction: true/);
  assert.match(router, /not_present_in_web_repository/);
});
