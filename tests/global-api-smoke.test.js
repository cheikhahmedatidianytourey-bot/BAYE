import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import net from 'node:net';

const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function freePort(){
 const server=net.createServer();
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const port=server.address().port;
 await new Promise(resolve=>server.close(resolve));
 return port;
}
test('gateway starts and exposes G62-G66 routes with safe defaults',async t=>{
 const token='test-only-global-smoke-token-'.padEnd(40,'x');
 const ownerToken='test-only-baye-owner-token-'.padEnd(48,'x');
 const ownerTokenHash=crypto.createHash('sha256').update(ownerToken).digest('hex');
 const apiFetch=(url,options={})=>fetch(url,{...options,headers:{...(options.headers||{}),authorization:'Bearer '+token}});
 const port=await freePort();
 const env={...process.env,PORT:String(port),BAYE_TASK_QUEUE_TOKEN:token,BAYE_OWNER_TOKEN_SHA256:ownerTokenHash,BAYE_OWNER_ID:'smoke-owner',DATABASE_URL:'',BAYE_DATABASE_URL:'',BAYE_DATASET_DATABASE_URL:'',FAL_KEY:''};
 const child=spawn(process.execPath,['server/index.js'],{env,stdio:'ignore'});
 t.after(()=>{if(child.exitCode===null)child.kill('SIGTERM');});
 const base='http://127.0.0.1:'+port;
 let ready=false,lastError=null;
 for(let i=0;i<50;i++){
  if(child.exitCode!==null)throw new Error('Gateway exited before health check: '+child.exitCode);
  try{const response=await fetch(base+'/health');if(response.ok){ready=true;break;}}catch(error){lastError=error;}
  await delay(100);
 }
 assert.equal(ready,true,'Gateway did not become healthy: '+String(lastError));
 const get=async path=>{const response=await apiFetch(base+path);assert.equal(response.status,200,path);return response.json();};
 assert.equal((await get('/api/compute-worker/status')).executionEnabled,false);
 const queueStatus=await apiFetch(base+'/api/controlled-task-queue/status');
 assert.equal(queueStatus.status,503,'Durable queue must fail closed without PostgreSQL migration 031 and HMAC secret');
 assert.match((await queueStatus.json()).error,/PostgreSQL.*migration 031.*secret HMAC/);
 assert.equal((await get('/api/execution-gate/status')).executionEnabled,false);
 const readiness=await get('/api/release-readiness');
 assert.equal(readiness.releaseReady,false);
 assert.equal(readiness.blockerFeatureIds.length,readiness.featureCount);
 const gate=await apiFetch(base+'/api/execution-gate/inspect',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({taskType:'dataset-validation',reference:'smoke:1',manifest:{version:1}})});
 assert.equal(gate.status,200);
 assert.equal((await gate.json()).executionEnabled,false);
 const evidence=await apiFetch(base+'/api/manual-test-evidence/validate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({featureId:'smoke',testCase:'Gateway smoke test',outcome:'passed',notes:'Route responded.',evidenceRefs:[]})});
 assert.equal(evidence.status,200);
 const evidenceResult=await evidence.json();
 assert.equal(evidenceResult.stored,false);
 assert.equal(evidenceResult.certified,false);
 const queue=await fetch(base+'/api/controlled-task-queue/tasks',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({taskType:'dataset-validation',reference:'public-probe'})});
 assert.equal(queue.status,401,'Shared task queue must reject requests without a bearer token');

 const anonymousVideo=await fetch(base+'/api/media/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'video',prompt:'BAYE launch film'})});
 assert.equal(anonymousVideo.status,401,'Video generation must reject anonymous visitors');
 const invalidOwnerVideo=await fetch(base+'/api/media/generate',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer invalid-owner-token-that-is-long-enough-to-test'} ,body:JSON.stringify({type:'video',prompt:'BAYE launch film'})});
 assert.equal(invalidOwnerVideo.status,401,'Video generation must reject invalid owner credentials');
 const ownerVideo=await fetch(base+'/api/media/generate',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+ownerToken},body:JSON.stringify({type:'video',prompt:'BAYE launch film'})});
 assert.equal(ownerVideo.status,503,'Authenticated owner reaches fail-closed provider check when fal.ai is not configured');
 assert.equal((await ownerVideo.json()).code,'VIDEO_PROVIDER_NOT_CONFIGURED');
 const anonymousStatus=await fetch(base+'/api/media/status?type=video&request_id=smoke-request');
 assert.equal(anonymousStatus.status,401,'Video polling must reject anonymous visitors');
 const ownerStatus=await fetch(base+'/api/media/status?type=video&request_id=smoke-request',{headers:{authorization:'Bearer '+ownerToken}});
 assert.equal(ownerStatus.status,503,'Authenticated owner reaches provider configuration check without fal.ai');
});
