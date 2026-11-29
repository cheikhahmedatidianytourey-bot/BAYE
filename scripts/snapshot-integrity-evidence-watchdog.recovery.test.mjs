import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createReplicationWatchdog} from './snapshot-integrity-evidence-watchdog.mjs';

function fixture(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'baye-g96-watchdog-recovery-'));
 const dirs={};
 for(const name of ['primary','replica','journal']){dirs[name]=path.join(root,name);fs.mkdirSync(dirs[name]);}
 const primaryLedgerFile=path.join(root,'primary-ledger.jsonl'),replicaLedgerFile=path.join(root,'replica-ledger.jsonl');
 fs.writeFileSync(primaryLedgerFile,'primary\n');fs.writeFileSync(replicaLedgerFile,'replica\n');
 const stateFile=path.join(root,'watch-state.json');
 return {root,stateFile,config:{primaryDirectory:dirs.primary,replicaDirectory:dirs.replica,journalDirectory:dirs.journal,primaryLedgerFile,replicaLedgerFile,stateFile,intervalMs:60_000}};
}
const healthy=()=>({status:'healthy',healthy:true,journal:{sequence:7,entryHash:'b'.repeat(64)},findings:['healthy']});

test('watchdog persists monitor exceptions as failures and resets after recovery',async()=>{
 const f=fixture();
 try{
  let calls=0;const timestamps=['2026-11-29T18:00:00.000Z','2026-11-29T18:01:00.000Z','2026-11-29T18:02:00.000Z'];
  const watchdog=createReplicationWatchdog(f.config,{now:()=>timestamps[calls],monitor:async()=>{calls++;if(calls<3)throw new Error('synthetic monitor failure');return healthy();}});
  const first=await watchdog.runOnce();
  assert.equal(first.status,'monitor_error');assert.equal(first.watchState.consecutiveFailures,1);assert.equal(first.watchState.totalCycles,1);
  assert.equal(first.watchState.firstUnresolvedAt,timestamps[0]);
  assert.equal(first.watchState.lastJournalSequence,0);assert.equal(first.watchState.lastJournalHash,null);
  const second=await watchdog.runOnce();
  assert.equal(second.status,'monitor_error');assert.equal(second.watchState.consecutiveFailures,2);assert.equal(second.watchState.totalCycles,2);
  assert.equal(second.watchState.firstUnresolvedAt,timestamps[0]);
  const third=await watchdog.runOnce();
  assert.equal(third.status,'healthy');assert.equal(third.watchState.consecutiveFailures,0);assert.equal(third.watchState.totalCycles,3);
  assert.equal(third.watchState.firstUnresolvedAt,null);assert.equal(third.watchState.lastHealthyAt,timestamps[2]);
  assert.equal(third.watchState.lastJournalSequence,7);assert.equal(third.watchState.lastJournalHash,'b'.repeat(64));
  const saved=JSON.parse(fs.readFileSync(f.stateFile,'utf8'));assert.deepEqual(saved,third.watchState);
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});

test('watchdog refuses malformed persisted state without overwriting it',()=>{
 const f=fixture();
 try{
  fs.writeFileSync(f.stateFile,JSON.stringify({schemaVersion:1,status:'healthy',totalCycles:'1',consecutiveFailures:0}));
  assert.throws(()=>createReplicationWatchdog(f.config,{monitor:async()=>healthy()}),/malformed/);
  assert.equal(fs.readFileSync(f.stateFile,'utf8'),JSON.stringify({schemaVersion:1,status:'healthy',totalCycles:'1',consecutiveFailures:0}));
 }finally{fs.rmSync(f.root,{recursive:true,force:true});}
});
