// Bounded workflow orchestration with integrity receipts for deterministic tool results.
import {createHash} from 'node:crypto';
import {executeSafeTool,getSafeToolCatalog} from './tool-execution.js';

function receiptFor(output){
 return createHash('sha256').update(JSON.stringify(output)).digest('hex');
}
export function verifyWorkflowReceipts(steps){
 if(!Array.isArray(steps))return {status:'failed',receiptsVerified:0,total:0,scope:'SHA-256 integrity only'};
 let verified=0;
 for(const step of steps){
  if(!step||step.status!=='completed'||typeof step.receipt!=='string'||!step.output)return {status:'failed',receiptsVerified:verified,total:steps.length,scope:'SHA-256 integrity only'};
  if(receiptFor(step.output)!==step.receipt)return {status:'failed',receiptsVerified:verified,total:steps.length,scope:'SHA-256 integrity only'};
  verified++;
 }
 return {status:verified===steps.length?'passed':'failed',receiptsVerified:verified,total:steps.length,algorithm:'SHA-256',scope:'integrity of recorded outputs only; factual or mathematical truth is not established'};
}
export function runSafeWorkflow(steps){
 if(!Array.isArray(steps)||steps.length<1||steps.length>5)throw new Error('Le workflow doit contenir de 1 à 5 étapes.');
 const results=[];
 for(let i=0;i<steps.length;i++){
  const step=steps[i];
  if(!step||typeof step!=='object'||typeof step.tool!=='string')throw new Error('Étape '+(i+1)+' invalide.');
  const output=executeSafeTool(step.tool,step.input||{});
  results.push({step:i+1,tool:step.tool,status:'completed',output,receipt:receiptFor(output)});
 }
 const verification=verifyWorkflowReceipts(results);
 if(verification.status!=='passed')throw new Error('Vérification des reçus du workflow échouée.');
 return {workflow:'BAYE Safe Workflow',status:'completed',steps:results,integrity:verification,truthEstablished:false,externalActions:false};
}
export function getWorkflowLimits(){return {maxSteps:5,tools:getSafeToolCatalog().map(t=>t.id),sequential:true,failFast:true,externalActions:false,requiresExplicitInputs:true,integrityReceipts:'SHA-256 per completed tool output'};}
