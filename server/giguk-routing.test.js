import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8');

test('GIGUÉK feature flag is isolated to the Studio generation endpoint', () => {
  const projectStart = source.indexOf("app.post('/api/projects/generate'");
  const buildTestStart = source.indexOf("app.post('/api/projects/build-test'");
  const generateStart = source.indexOf("app.post('/api/generate'");
  const agentStart = source.indexOf("app.post('/api/agent'");

  assert.ok(projectStart >= 0 && buildTestStart > projectStart);
  assert.ok(generateStart > buildTestStart && agentStart > generateStart);

  const projectRoute = source.slice(projectStart, buildTestStart);
  const generateRoute = source.slice(generateStart, agentStart);

  assert.equal(projectRoute.includes('BAYE_GIGUK_ENABLED'), false);
  assert.match(generateRoute, /const routed = buildDomainSystemPrompt\(kind, prompt\)/);
  assert.match(generateRoute, /if \(process\.env\.BAYE_GIGUK_ENABLED === 'true'\)/);
  assert.ok(generateRoute.indexOf('BAYE_GIGUK_ENABLED') < generateRoute.indexOf('const key=process.env.AI_API_KEY;'));
});

test('GIGUÉK routing remains opt-in and preserves the current provider path by default', () => {
  const generateStart = source.indexOf("app.post('/api/generate'");
  const agentStart = source.indexOf("app.post('/api/agent'");
  const generateRoute = source.slice(generateStart, agentStart);

  assert.match(generateRoute, /if \(process\.env\.BAYE_GIGUK_ENABLED === 'true'\)/);
  assert.match(generateRoute, /const key=process\.env\.AI_API_KEY;/);
  assert.match(generateRoute, /callAI\(\{key,endpoint,model,messages,max_tokens:8192/);
});

test('BAYE Agent uses two bounded GIGUÉK calls only when explicitly enabled', () => {
  const agentStart = source.indexOf("app.post('/api/agent'");
  assert.ok(agentStart >= 0);
  const agentRoute = source.slice(agentStart);
  assert.match(agentRoute, /BAYE_GIGUK_ENABLED === 'true'/);
  assert.match(agentRoute, /taskType: 'plan'/);
  assert.match(agentRoute, /taskType,/);
  assert.match(agentRoute, /giguk_agent_plan/);
  assert.match(agentRoute, /giguk_agent_result/);
  assert.match(agentRoute, /enforceFreeQuota\('agent'\)/);
});


test('BAYE Conversation routes bounded session history through the V044-journaled GIGUEK adapter when enabled', () => {
  const chatStart = source.indexOf("app.post('/api/chat'");
  const generateStart = source.indexOf("app.post('/api/generate'");
  assert.ok(chatStart >= 0 && generateStart > chatStart);
  const chatRoute = source.slice(chatStart, generateStart);
  assert.match(chatRoute, /BAYE_GIGUK_ENABLED === 'true'/);
  assert.match(chatRoute, /checked\.messages\.map/);
  assert.match(chatRoute, /module: 'conversation'/);
  assert.match(chatRoute, /gigukResult\.journal/);
  assert.ok(chatRoute.indexOf("BAYE_GIGUK_ENABLED") < chatRoute.indexOf("const key=process.env.AI_API_KEY;"));
});
