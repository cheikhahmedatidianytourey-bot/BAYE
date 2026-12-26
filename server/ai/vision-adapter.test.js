import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeCloudflareVision,CLOUDFLARE_VISION_MODEL,VisionProviderError} from './vision-adapter.js';

const env={AI_VISION_ENABLED:'true',AI_VISION_META_LICENSE_ACCEPTED:'true',AI_VISION_FREE_TIER_CONFIRMED:'true',CLOUDFLARE_ACCOUNT_ID:'account-123',CLOUDFLARE_API_TOKEN:'token-secret'};
const messages=[{role:'user',content:[{type:'text',text:'Décris cette image.'},{type:'image_url',image_url:{url:'data:image/png;base64,aGVsbG8='}}]}];

test('Vision sends image data to the dedicated Cloudflare model and returns verified text',async()=>{
 let request;
 const result=await analyzeCloudflareVision({messages,env,fetchImpl:async(url,options)=>{request={url,options};return new Response(JSON.stringify({success:true,result:{response:'Un objet est visible.'}}),{status:200,headers:{'content-type':'application/json'}});}});
 assert.match(request.url,new RegExp(CLOUDFLARE_VISION_MODEL.replaceAll('/','\\/')));
 assert.equal(request.options.headers.Authorization,'Bearer token-secret');
 const payload=JSON.parse(request.options.body);
 assert.equal(payload.messages[0].content[1].image_url.url,messages[0].content[1].image_url.url);
 assert.equal(result.piece,'Un objet est visible.');
 assert.equal(result.model,CLOUDFLARE_VISION_MODEL);
 assert.equal(result.providerId,'cloudflare-workers-ai');
});

test('Vision fails closed until explicit activation and Meta license acceptance',async()=>{
 await assert.rejects(()=>analyzeCloudflareVision({messages,env:{...env,AI_VISION_META_LICENSE_ACCEPTED:'false'},fetchImpl:async()=>{throw new Error('network must not be called');}}),{code:'VISION_NOT_CONFIGURED'});
});

test('Vision rejects malformed image data before network access',async()=>{
 await assert.rejects(()=>analyzeCloudflareVision({messages:[{role:'user',content:[{type:'image_url',image_url:{url:'https://example.com/image.png'}}]}],env,fetchImpl:async()=>{throw new Error('network must not be called');}}),{code:'VISION_INVALID_IMAGE'});
});

test('Vision stops on free quota exhaustion without a paid fallback',async()=>{
 await assert.rejects(()=>analyzeCloudflareVision({messages,env,fetchImpl:async()=>new Response('quota',{status:429})}),error=>{
  assert.ok(error instanceof VisionProviderError);assert.equal(error.code,'VISION_QUOTA_EXHAUSTED');assert.equal(error.status,429);return true;
 });
});

test('Vision never includes provider credentials in public errors',async()=>{
 await assert.rejects(()=>analyzeCloudflareVision({messages,env,fetchImpl:async()=>new Response('denied',{status:403})}),error=>{
  assert.equal(error.code,'VISION_ACCESS_REJECTED');assert.equal(error.publicMessage.includes('token-secret'),false);return true;
 });
});
