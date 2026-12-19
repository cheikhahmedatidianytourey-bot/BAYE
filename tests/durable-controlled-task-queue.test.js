import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createDurableControlledTaskQueue } from '../server/ai/durable-controlled-task-queue.js';

function fakePool() {
  const tasks = new Map(), events = [];
  const client = {
    async query(sql, args = []) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.startsWith('SELECT task_id, sequence, stage')) return { rows: events.filter(e => e.nonce === args[0]) };
      if (sql.startsWith('SELECT task_id FROM baye_controlled_task_events')) return { rows: events.filter(e => e.nonce === args[0]) };
      if (sql.startsWith('INSERT INTO baye_controlled_tasks')) { tasks.set(args[0], { id:args[0],task_type:args[1],reference:args[2],stage:args[3],created_at:args[4],updated_at:args[4],event_count:1 }); return { rows: [] }; }
      if (sql.startsWith('INSERT INTO baye_controlled_task_events')) { events.push({task_id:args[0],sequence:args[1],nonce:args[2],stage:args[3],note:args[4],occurred_at:args[5],previous_hmac:args[6],event_hmac:args[7]}); return { rows: [] }; }
      if (sql.startsWith('SELECT id, task_type') && sql.includes('FOR UPDATE')) return { rows: tasks.has(args[0]) ? [tasks.get(args[0])] : [] };
      if (sql.startsWith('SELECT event_hmac')) return { rows: events.filter(e=>e.task_id===args[0]).slice(-1).map(e=>({event_hmac:e.event_hmac})) };
      if (sql.startsWith('UPDATE baye_controlled_tasks')) { const t=tasks.get(args[0]); Object.assign(t,{stage:args[1],updated_at:args[2],event_count:args[3]}); return {rows:[]}; }
      if (sql.startsWith('SELECT sequence, nonce')) return { rows: events.filter(e=>e.task_id===args[0]).sort((a,b)=>a.sequence-b.sequence) };
      if (sql.startsWith('SELECT id, task_type') && sql.includes('WHERE id = $1')) return { rows: tasks.has(args[0]) ? [tasks.get(args[0])] : [] };
      if (sql.startsWith('SELECT COUNT')) return { rows: [{stored_tasks:tasks.size}] };
      if (sql.startsWith('SELECT id, task_type') && sql.includes('ORDER BY created_at')) return { rows: [...tasks.values()].slice(0,args[0]) };
      throw new Error('Unexpected SQL: '+sql);
    },
    release() {},
  };
  return { tasks, events, connect: async()=>client, query: client.query };
}
const secret = 'test-only-hmac-secret-with-32-bytes-minimum';
let nonceCounter = 0;
const nonce = () => 'nonce_test_' + String(++nonceCounter).padStart(8,'0');
test('requires a strong HMAC secret and PostgreSQL pool', () => {
  assert.throws(()=>createDurableControlledTaskQueue({pool:{},hmacSecret:'short'}));
});
test('persists allowlisted metadata with a chained HMAC receipt', async () => {
  const pool=fakePool(), queue=createDurableControlledTaskQueue({pool,hmacSecret:secret,idFactory:()=>crypto.randomUUID()});
  const r=await queue.enqueue({taskType:'dataset-validation',reference:'receipt:1',nonce:nonce()});
  assert.equal(r.status,'queued'); assert.equal(r.task.events.length,1);
  assert.match(r.task.events[0].hmac,/^[a-f0-9]{64}$/); assert.equal(r.task.integrity.verified,true); assert.equal(r.executionEnabled,false);
});
test('rejects unsupported task types and malformed nonces', async () => {
  const queue=createDurableControlledTaskQueue({pool:fakePool(),hmacSecret:secret});
  assert.equal((await queue.enqueue({taskType:'shell',reference:'x',nonce:nonce()})).status,'rejected');
  assert.equal((await queue.enqueue({taskType:'resource-inspection',reference:'x',nonce:'bad'})).status,'rejected');
});
test('nonce cannot be reused and transitions append chained events', async () => {
  const pool=fakePool(), queue=createDurableControlledTaskQueue({pool,hmacSecret:secret});
  const n=nonce(), created=await queue.enqueue({taskType:'model-evaluation-plan',reference:'run:1',nonce:n});
  assert.equal((await queue.enqueue({taskType:'model-evaluation-plan',reference:'run:2',nonce:n})).status,'conflict');
  const changed=await queue.transition({id:created.task.id,stage:'review-pending',nonce:nonce()});
  assert.equal(changed.status,'updated'); assert.equal(changed.task.events.length,2);
  assert.equal(changed.task.events[1].previousHmac,changed.task.events[0].hmac); assert.equal(changed.task.integrity.verified,true);
});
test('terminal transitions and blocked reason are enforced', async () => {
  const queue=createDurableControlledTaskQueue({pool:fakePool(),hmacSecret:secret});
  const created=await queue.enqueue({taskType:'resource-inspection',reference:'inventory:1',nonce:nonce()});
  assert.equal((await queue.transition({id:created.task.id,stage:'blocked',nonce:nonce()})).status,'rejected');
  assert.equal((await queue.transition({id:created.task.id,stage:'blocked',note:'review',nonce:nonce()})).status,'updated');
  assert.equal((await queue.transition({id:created.task.id,stage:'cancelled',note:'late',nonce:nonce()})).status,'blocked');
});
test('reports durable metadata without enabling workers or payload execution', async () => {
  const queue=createDurableControlledTaskQueue({pool:fakePool(),hmacSecret:secret});
  const s=await queue.status(); assert.equal(s.executionEnabled,false); assert.equal(s.workerDispatchEnabled,false);
  assert.equal(s.integrity,'HMAC-SHA256 chained events; nonce uniqueness enforced by PostgreSQL');
});
