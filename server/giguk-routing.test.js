import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8');

test('GIGUÉK feature flag routes Builder and Studio generation without silent provider fallback', () => {
  const projectStart = source.indexOf("app.post('/api/projects/generate'");
  const buildTestStart = source.indexOf("app.post('/api/projects/build-test'");
  const generateStart = source.indexOf("app.post('/api/generate'");
  const agentStart = source.indexOf("app.post('/api/agent'");
  assert.ok(projectStart >= 0 && buildTestStart > projectStart && generateStart > buildTestStart && agentStart > generateStart);
  const projectRoute = source.slice(projectStart, buildTestStart);
  const generateRoute = source.slice(generateStart, agentStart);
  assert.match(projectRoute, /BAYE_GIGUK_ENABLED==='true'/);
  assert.match(projectRoute, /taskType:'code'/);
  assert.match(projectRoute, /outputFormat:'json'/);
  assert.match(projectRoute, /module:'builder'/);
  assert.match(projectRoute, /parseGeneratedProject\(generated\.piece\)/);
  assert.match(projectRoute, /generated\.journal/);
  assert.ok(projectRoute.indexOf('BAYE_GIGUK_ENABLED') < projectRoute.indexOf('const key=process.env.AI_API_KEY;'));
  assert.match(generateRoute, /const routed = buildDomainSystemPrompt\(kind, prompt\)/);
  assert.match(generateRoute, /if \(process\.env\.BAYE_GIGUK_ENABLED === 'true'\)/);
  assert.ok(generateRoute.indexOf('BAYE_GIGUK_ENABLED') < generateRoute.indexOf('const key=process.env.AI_API_KEY;'));
});

test('GIGUÉK routing remains opt-in and preserves the current provider path by default', () => {
  const generateStart = source.indexOf("app.post('/api/generate'");
  const agentStart = source.indexOf("app.post('/api/agent'");
  const generateRoute = source.slice(generateStart, agentStart);
  assert.match(generateRoute, /if \(process\.env\.BAYE_GIGUK_ENABLED === 'true'\)/);
  assert.match(generateRoute, /const key=process.env.AI_API_KEY;/);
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

test('BAYE Academy uses the V044-journaled adapter for each solve and research stage', () => {
  const academy = readFileSync(new URL('./academy/router.js', import.meta.url), 'utf8');
  assert.match(academy, /createAcademyCompletion\(\{ callAI, callGiguk, env \}\)/);
  assert.match(academy, /module: 'academy'/);
  assert.equal(academy.split('await complete({').length - 1, 6);
  assert.match(academy, /journal: \[first\.journal, reviewed\.journal\]/);
  assert.match(academy, /journal: \[analysis\.journal, candidate\.journal, critique\.journal, synthesis\.journal\]/);
});

test('GIGUÉK Conversation defines the final user message before quality evaluation', () => {
  const chatStart = source.indexOf("app.post('/api/chat'");
  const generateStart = source.indexOf("app.post('/api/generate'");
  const chatRoute = source.slice(chatStart, generateStart);
  const assignment = chatRoute.indexOf("const lastUser=checked.messages.at(-1);");
  const gigukBranch = chatRoute.indexOf("if (process.env.BAYE_GIGUK_ENABLED === 'true')");
  assert.ok(assignment >= 0 && assignment < gigukBranch);
  assert.ok(chatRoute.slice(gigukBranch).includes('evaluateStudioResponse({ prompt: lastUser.content'));
});

test('GIGUÉK Studio receives the domain instruction as well as the user prompt', () => {
  const generateStart = source.indexOf("app.post('/api/generate'");
  const agentStart = source.indexOf("app.post('/api/agent'");
  const generateRoute = source.slice(generateStart, agentStart);
  assert.ok(generateRoute.includes('goal: routed.systemPrompt'));
});

test('Academy solve and research stages bound prior-stage context for the 20k adapter limit', () => {
  const academy = readFileSync(new URL('./academy/router.js', import.meta.url), 'utf8');
  assert.ok(academy.includes('boundedContext(first.piece, 5000'));
  assert.ok(academy.includes("env.BAYE_GIGUK_ENABLED === 'true' ? boundAcademyContext"));
  assert.ok(academy.includes('boundedContext(analysis.piece, 2500'));
  assert.ok(academy.includes('boundedContext(candidate.piece, 2500'));
  assert.ok(academy.includes('boundedContext(input.problem, 8000'));
});
