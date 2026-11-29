import test from 'node:test';
import assert from 'node:assert/strict';
import { validateBuildTestRequest, inspectBuildTestRequest } from '../server/project-build-test-api.js';

const validFiles=()=>[
  {path:'package.json',content:JSON.stringify({scripts:{build:'vite build'}})},
  {path:'src/main.jsx',content:'export default function App(){return null}'}
];

test('rejects missing and empty file arrays',()=>{
  assert.equal(validateBuildTestRequest(null).valid,false);
  assert.equal(validateBuildTestRequest([]).valid,false);
});
test('rejects invalid file shape and excessive manifest',()=>{
  assert.equal(validateBuildTestRequest([{path:'a'}]).valid,false);
  assert.equal(validateBuildTestRequest(Array.from({length:81},(_,i)=>({path:String(i),content:''}))).valid,false);
});
test('passes a valid static preflight without executing generated code',async()=>{
  const result=await inspectBuildTestRequest(validFiles());
  assert.equal(result.passed,true);
  assert.equal(result.stage,'preflight');
  assert.equal(result.executionEnabled,false);
  assert.equal(result.buildVerified,false);
  assert.equal(result.sandboxAvailable,false);
});
test('rejects unsafe paths during static preflight',async()=>{
  const result=await inspectBuildTestRequest([
    {path:'package.json',content:JSON.stringify({scripts:{build:'vite build'}})},
    {path:'../bad',content:'x'}
  ]);
  assert.equal(result.passed,false);
  assert.equal(result.stage,'preflight');
  assert.ok(result.issues.some(issue=>issue.code==='UNSAFE_PATH'));
});
test('rejects malformed package manifests before any execution',async()=>{
  const result=await inspectBuildTestRequest([{path:'package.json',content:'{bad'}]);
  assert.equal(result.passed,false);
  assert.ok(result.issues.some(issue=>issue.code==='PACKAGE_JSON_INVALID'));
  assert.equal(result.executionEnabled,false);
});
test('rejects projects without a build script',async()=>{
  const result=await inspectBuildTestRequest([{path:'package.json',content:'{}'}]);
  assert.equal(result.passed,false);
  assert.ok(result.issues.some(issue=>issue.code==='BUILD_SCRIPT_MISSING'));
});
