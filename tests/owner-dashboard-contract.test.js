import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dashboard = await readFile(new URL('../src/OwnerDashboard.jsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const navigation = await readFile(new URL('../src/navigation.js', import.meta.url), 'utf8');

test('OWNER dashboard uses server-authenticated endpoints', () => {
  assert.match(dashboard, /\/api\/owner\/login\/code/);
  assert.match(dashboard, /\/api\/owner\/login\/options/);
  assert.match(dashboard, /\/api\/owner\/login\/verify/);
  assert.match(dashboard, /\/api\/owner\/enroll\/options/);
  assert.match(dashboard, /\/api\/owner\/enroll\/verify/);
  assert.match(dashboard, /\/api\/owner\/session/);
  assert.match(dashboard, /\/api\/owner\/access/);
  assert.match(dashboard, /\/api\/owner\/admins/);
  assert.match(dashboard, /method:\s*'POST'/);
  assert.match(dashboard, /method:\s*'DELETE'/);
});

test('OWNER credential is not persisted in browser storage', () => {
  assert.doesNotMatch(dashboard, /localStorage|sessionStorage/);
  assert.match(dashboard, /useState\(''\)/);
  assert.match(dashboard, /Code secret personnel/);
  assert.match(dashboard, /setCode\(''\)/);
  assert.match(dashboard, /startAuthentication/);
  assert.match(dashboard, /startRegistration/);
  assert.match(dashboard, /browserSupportsWebAuthn/);
  assert.match(dashboard, /Fermer la session/);
  assert.doesNotMatch(dashboard, /app\.post\(['"]\/api\/owner\/session/);
});

test('dashboard does not expose unsupported management actions as active', () => {
  assert.match(dashboard, /Journal d’audit/);
  assert.match(dashboard, /Appareils et code personnel/);
  assert.match(dashboard, /Changer mon code et fermer les sessions/);
  assert.match(dashboard, /Aucune action exposée ici/);
  assert.match(dashboard, /En attente des routes sécurisées/);
});

test('OWNER dashboard is reachable from the app navigation', () => {
  assert.match(app, /import OwnerDashboard from '\.\/OwnerDashboard\.jsx'/);
  assert.match(app, /tab==='OWNER'\?<OwnerDashboard\/>/);
  assert.match(navigation, /\['OWNER','♛'\]/);
});

test('OWNER audit view uses a dedicated paginated server endpoint', () => {
  assert.match(dashboard, /\/api\/owner\/audit\?page=1&pageSize=25/);
  assert.match(dashboard, /refreshAudit/);
  assert.match(dashboard, /Journal d’audit/);
});
