import test from 'node:test';
import assert from 'node:assert/strict';
import { getGlobalCapabilityCatalog, resolveGlobalCapability } from './global-capability-router.js';

test('global catalog discloses local, provider-dependent and unavailable capabilities', () => {
  const catalog = getGlobalCapabilityCatalog({
    vision: { configured: false },
    media: { image: { configured: true }, video: { configured: false } }
  });
  const find = id => catalog.capabilities.find(item => item.id === id);
  assert.equal(find('core.calculator').status, 'operational_local');
  assert.equal(find('vision.image').status, 'explicit_configuration_required');
  assert.equal(find('motion.video').status, 'provider_dependent_and_potentially_paid');
  assert.equal(find('video.cleaner').status, 'not_present_in_web_repository');
  assert.equal(catalog.routesExecuteAutomatically, false);
});

test('explicit image and video creation prompts hand off to Motion without starting generation', () => {
  const image = resolveGlobalCapability('Crée une image futuriste de Dakar', { media: { image: { configured: true } } });
  const video = resolveGlobalCapability('Génère une vidéo de présentation', { media: { video: { configured: false } } });
  assert.equal(image.id, 'motion.image');
  assert.equal(image.status, 'provider_configured_quota_unverified');
  assert.equal(video.id, 'motion.video');
  assert.match(video.status, /potentially_paid/);
  assert.equal(video.executionStarted, false);
  assert.equal(video.requiresUserAction, true);
});

test('explicit module requests route to Academy, Builder and Agent', () => {
  assert.equal(resolveGlobalCapability('Aide-moi à résoudre cet exercice de physique').target, 'Academy');
  assert.equal(resolveGlobalCapability('Crée une application de gestion scolaire').target, 'Builder');
  assert.equal(resolveGlobalCapability('Utilise un agent BAYE pour cette mission').target, 'Agent');
});

test('generic prompts and media analysis requests do not trigger specialized handoffs', () => {
  assert.equal(resolveGlobalCapability('Bonjour BAYE'), null);
  assert.equal(resolveGlobalCapability('Explique la photosynthèse'), null);
  assert.equal(resolveGlobalCapability('Analyse cette vidéo'), null);
  assert.equal(resolveGlobalCapability('Analyse cette image', { hasAttachments: true }), null);
});

test('catalog and handoff metadata never include secrets', () => {
  const catalog = getGlobalCapabilityCatalog({ vision: { configured: true, key: 'secret' } });
  const route = resolveGlobalCapability('Génère une vidéo', { media: { video: { configured: false, token: 'secret' } } });
  assert.equal(JSON.stringify(catalog).includes('secret'), false);
  assert.equal(JSON.stringify(route).includes('secret'), false);
});
