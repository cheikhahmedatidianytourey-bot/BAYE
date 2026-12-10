import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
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
 const port=await freePort();
 const env={...process.env,PORT:String(port),BAYE_TASK_QUEUE_TOKEN:'',DATABASE_URL:'',BAYE_DATABASE_URL:'',BAYE_DATASET_DATABASE_URL:''};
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
 const get=async path=>{const response=await fetch(base+path);assert.equal(response.status,200,path);return response.json();};
 assert.equal((await get('/api/compute-worker/status')).executionEnabled,false);
 assert.equal((await get('/api/controlled-task-queue/status')).payloadExecution,false);
 assert.equal((await get('/api/execution-gate/status')).executionEnabled,false);
 const readiness=await get('/api/release-readiness');
 assert.equal(readiness.releaseReady,false);
 assert.equal(readiness.blockerFeatureIds.length,readiness.featureCount);
 const gate=await fetch(base+'/api/execution-gate/inspect',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({taskType:'dataset-validation',reference:'smoke:1',manifest:{version:1}})});
 assert.equal(gate.status,200);
 assert.equal((await gate.json()).executionEnabled,false);
 const evidence=await fetch(base+'/api/manual-test-evidence/validate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({featureId:'smoke',testCase:'Gateway smoke test',outcome:'passed',notes:'Route responded.',evidenceRefs:[]})});
 assert.equal(evidence.status,200);
 const evidenceResult=await evidence.json();
 assert.equal(evidenceResult.stored,false);
 assert.equal(evidenceResult.certified,false);
 const queue=await fetch(base+'/api/controlled-task-queue/tasks',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({taskType:'dataset-validation',reference:'public-probe'})});
 assert.equal(queue.status,503,'Shared task queue must stay closed without its dedicated token');
 const video=await fetch(base+'/api/media/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({type:'video',prompt:'must not generate'})});
 assert.equal(video.status,410,'BAYE must reject video generation explicitly');
 assert.equal((await video.json()).code,'VIDEO_GENERATION_DISABLED');

});
