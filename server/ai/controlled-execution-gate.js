// G64: deterministic execution-policy gate. Does not execute or dispatch jobs.
import crypto from 'node:crypto';
const ALLOWED=new Set(['dataset-validation','model-evaluation-plan','resource-inspection']);
const MAX_REF=160,MAX_MANIFEST_BYTES=8192,MAX_MANIFEST_DEPTH=32;
function canonicalize(value,depth=0){
 if(depth>MAX_MANIFEST_DEPTH)throw new Error('Manifest nesting limit exceeded.');
 if(Array.isArray(value))return value.map(item=>canonicalize(item,depth+1));
 if(value&&typeof value==='object'){
  const entries=Object.keys(value).sort().map(key=>[key,canonicalize(value[key],depth+1)]);
  return Object.fromEntries(entries);
 }
 return value;
}
export function inspectExecutionGate(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return {status:'rejected',reason:'Policy input object required.'};
 if(!ALLOWED.has(input.taskType))return {status:'blocked',reason:'Task type is not allowlisted.'};
 if(typeof input.reference!=='string'||!input.reference.trim()||input.reference.length>MAX_REF)return {status:'blocked',reason:'Bounded task reference required.'};
 if(input.manifest===undefined||input.manifest===null)return {status:'blocked',reason:'Manifest required for policy inspection.'};
 let serialized;try{serialized=JSON.stringify(canonicalize(input.manifest));}catch{return {status:'blocked',reason:'Manifest is not safely serializable.'};}
 if(typeof serialized!=='string'||Buffer.byteLength(serialized,'utf8')>MAX_MANIFEST_BYTES)return {status:'blocked',reason:'Manifest exceeds the 8192-byte UTF-8 policy limit.'};
 const digest=crypto.createHash('sha256').update(serialized,'utf8').digest('hex');
 const checks=[{name:'allowlisted-task',passed:true},{name:'bounded-reference',passed:true},{name:'bounded-manifest-utf8-bytes',passed:true},{name:'canonical-manifest-digest',passed:true}];
 const policyReceipt={taskType:input.taskType,reference:input.reference.trim(),manifestDigest:digest,checks,issuedAt:new Date().toISOString(),executionEnabled:false,dispatchEnabled:false,provisioningEnabled:false};
 return {status:'policy-inspected',receipt:policyReceipt,executionEnabled:false,dispatchEnabled:false,scope:'policy preflight only; no execution or worker dispatch'};
}
export function getExecutionGateStatus(){return {stage:'controlled-execution-policy-gate',allowlistedTaskTypes:[...ALLOWED],manifestMaxUtf8Bytes:MAX_MANIFEST_BYTES,manifestMaxDepth:MAX_MANIFEST_DEPTH,canonicalDigest:true,executionEnabled:false,dispatchEnabled:false,provisioningEnabled:false,scope:'preflight inspection only'};}
