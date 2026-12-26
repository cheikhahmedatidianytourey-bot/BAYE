import test from 'node:test';
import assert from 'node:assert/strict';
import {getVisionCapabilityStatus} from './vision-capability.js';
const base={CLOUDFLARE_ACCOUNT_ID:'account',CLOUDFLARE_API_TOKEN:'secret',AI_VISION_ENABLED:'true',AI_VISION_META_LICENSE_ACCEPTED:'true',AI_VISION_FREE_TIER_CONFIRMED:'true'};
test('vision stays disabled without activation, license acceptance and Cloudflare credentials',()=>{
 assert.equal(getVisionCapabilityStatus({...base,AI_VISION_ENABLED:'false'}).configured,false);
 assert.equal(getVisionCapabilityStatus({...base,AI_VISION_META_LICENSE_ACCEPTED:'false'}).configured,false);
 assert.equal(getVisionCapabilityStatus({...base,AI_VISION_FREE_TIER_CONFIRMED:'false'}).configured,false);
 assert.equal(getVisionCapabilityStatus({AI_VISION_ENABLED:'true',AI_VISION_META_LICENSE_ACCEPTED:'true'}).configured,false);
});
test('vision reports only the fixed image-capable model after all gates pass',()=>{
 const status=getVisionCapabilityStatus(base);assert.equal(status.configured,true);assert.equal(status.provider,'cloudflare-workers-ai');assert.equal(status.model,'@cf/meta/llama-3.2-11b-vision-instruct');assert.equal(status.imageAnalysis,true);assert.equal(status.sampledVideoAnalysis,true);assert.equal(status.fullVideoUnderstanding,false);assert.equal(status.audioTrackAnalysis,false);assert.equal(JSON.stringify(status).includes('secret'),false);
});
test('an unapproved model override cannot falsely activate vision',()=>{assert.equal(getVisionCapabilityStatus({...base,AI_VISION_MODEL:'openai/gpt-oss-20b'}).configured,false);});
