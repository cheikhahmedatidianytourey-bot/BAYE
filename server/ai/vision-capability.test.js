import test from 'node:test';
import assert from 'node:assert/strict';
import { getVisionCapabilityStatus } from './vision-capability.js';

test('vision remains disabled unless explicitly enabled with a configured provider', () => {
  const status = getVisionCapabilityStatus({ AI_API_KEY: 'secret', AI_MODEL: 'vision-model' });
  assert.equal(status.configured, false);
  assert.equal(status.status, 'not-configured');
  assert.equal(JSON.stringify(status).includes('secret'), false);
});

test('explicit vision configuration enables image and sampled-video analysis only', () => {
  const status = getVisionCapabilityStatus({
    AI_API_KEY: 'secret',
    AI_MODEL: 'text-model',
    AI_VISION_MODEL: 'vision-model',
    AI_VISION_ENABLED: 'true'
  });
  assert.equal(status.configured, true);
  assert.equal(status.model, 'vision-model');
  assert.equal(status.imageAnalysis, true);
  assert.equal(status.sampledVideoAnalysis, true);
  assert.equal(status.fullVideoUnderstanding, false);
  assert.equal(status.audioTrackAnalysis, false);
  assert.equal(JSON.stringify(status).includes('secret'), false);
});

test('vision cannot be enabled without provider credentials and a model', () => {
  assert.equal(getVisionCapabilityStatus({ AI_VISION_ENABLED: 'true', AI_MODEL: 'm' }).configured, false);
  assert.equal(getVisionCapabilityStatus({ AI_VISION_ENABLED: 'true', AI_API_KEY: 'k' }).configured, false);
});
