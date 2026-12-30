import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const dashboard = await readFile(new URL('../src/OwnerDashboard.jsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.jsx', import.meta.url), 'utf8');
const navigation = await readFile(new URL('../src/navigation.js', import.meta.url), 'utf8');
const server = await readFile(new URL('../server/index.js', import.meta.url), 'utf8');

test('OWNER dashboard uses server-authenticated endpoints', () => {
  assert.match(dashboard, /\/api\/owner\/access/);
  assert.match(dashboard, /\/api\/owner\/admins/);
  assert.match(dashboard, /method:\s*'POST'/);
  assert.match(dashboard, /method:\s*'DELETE'/);
});

test('OWNER credential is not persisted in browser storage', () => {
  assert.doesNotMatch(dashboard, /localStorage|sessionStorage/);
  assert.match(dashboard, /useState\(''\)/);
  assert.match(dashboard, /Fermer la session/);
});

test('dashboard does not expose unsupported management actions as active', () => {
  assert.match(dashboard, /Journal d’audit/);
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

test('OWNER dashboard requires a platform WebAuthn ceremony before loading protected data', () => {
  assert.match(dashboard, /startAuthentication/);
  assert.match(dashboard, /startRegistration/);
  assert.match(dashboard, /\/api\/owner\/webauthn\/auth\/verify/);
  assert.match(dashboard, /\/api\/owner\/webauthn\/register\/verify/);
  assert.match(dashboard, /api\('\/api\/owner\/admins', sessionToken\)/);
  assert.match(dashboard, /api\('\/api\/owner\/audit\?page=1&pageSize=25', nextSessionToken\)/);
});

test('first OWNER passkey enrollment requires a separate one-time authorization token', () => {
  assert.match(dashboard, /owner-enrollment-token/);
  assert.match(dashboard, /enrollmentToken: enrollment/);
  assert.match(server, /BAYE_OWNER_ENROLLMENT_TOKEN_SHA256/);
  assert.match(server, /verifyOwnerEnrollmentToken\(req\.body\?\.enrollmentToken, ownerEnrollmentTokenHash\)/);
  assert.match(server, /consumeEnrollmentAuthorization\(\)/);
  assert.match(server, /L’autorisation initiale de passkey a déjà été utilisée/);
  assert.match(server, /app\.post\('\/api\/owner\/webauthn\/register\/options', ownerWebAuthnLimiter, authenticateBayeOwner/);
});

test('OWNER raw secret is used only for bootstrap and passkey ceremonies', () => {
  assert.match(dashboard, /api\('\/api\/owner\/access', token\.trim\(\)\)/);
  assert.match(dashboard, /\/api\/owner\/webauthn\/auth\/options', token\.trim\(\)/);
  assert.doesNotMatch(dashboard, /api\('\/api\/owner\/admins', token\.trim\(\)/);
  assert.doesNotMatch(dashboard, /api\('\/api\/owner\/audit[^']*', token\.trim\(\)/);
});

test('server requires verified platform user verification and a WebAuthn session on dashboard routes', () => {
  assert.match(server, /authenticatorAttachment:\s*'platform'/);
  assert.match(server, /userVerification:\s*'required'/);
  assert.match(server, /requireUserVerification:\s*true/);
  assert.match(server, /app\.get\('\/api\/owner\/admins', authenticateBayeOwnerSession/);
  assert.match(server, /app\.get\('\/api\/owner\/audit', authenticateBayeOwnerSession/);
  assert.match(server, /app\.post\('\/api\/owner\/admins', authenticateBayeOwnerSession/);
  assert.match(server, /app\.delete\('\/api\/owner\/admins\/\:id', authenticateBayeOwnerSession/);
});

test('verified OWNER session opens independently from optional dashboard data', () => {
  const sessionSetup = dashboard.indexOf('setSessionToken(nextSessionToken);');
  const dataLoad = dashboard.indexOf('Promise.allSettled([');
  assert.ok(sessionSetup >= 0 && dataLoad > sessionSetup);
  assert.match(dashboard, /setAdminsAvailable\(false\)/);
  assert.match(dashboard, /setAuditAvailable\(false\)/);
  assert.match(dashboard, /Registre indisponible/);
  assert.match(dashboard, /Journal d’audit indisponible/);
  assert.match(dashboard, /Session OWNER ouverte, mais chargement indisponible/);
});


test('OWNER server refuses an implicit default owner identity', () => {
  assert.match(server, /const ownerId = process\.env\.BAYE_OWNER_ID\?\.trim\(\) \|\| ''/);
  assert.match(server, /ownerWebAuthnRpId && ownerId/);
});
