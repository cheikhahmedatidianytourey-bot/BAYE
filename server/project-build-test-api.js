import { validateProjectFiles } from './project-output-validator.js';

const MAX_INPUT_FILES=80;
const MAX_INPUT_BYTES=500_000;

export function validateBuildTestRequest(files){
  if(!Array.isArray(files))return {valid:false,error:'files must be an array'};
  if(files.length===0)return {valid:false,error:'Le projet ne contient aucun fichier.'};
  if(files.length>MAX_INPUT_FILES)return {valid:false,error:'Projet trop volumineux en nombre de fichiers.',limit:MAX_INPUT_FILES};
  let total=0;
  for(const f of files){
    if(!f||typeof f.path!=='string'||typeof f.content!=='string')return {valid:false,error:'Chaque fichier doit contenir path et content en texte.'};
    total+=Buffer.byteLength(f.content,'utf8');
    if(total>MAX_INPUT_BYTES)return {valid:false,error:'Projet trop volumineux.',limitBytes:MAX_INPUT_BYTES};
  }
  return {valid:true,totalBytes:total};
}

/**
 * Free, static preflight only. It validates paths, sizes and the build manifest.
 * It never allocates a sandbox, installs dependencies or executes generated code.
 */
export async function inspectBuildTestRequest(files){
  const request=validateBuildTestRequest(files);
  if(!request.valid)return {
    passed:false,
    stage:'request',
    issues:[{code:'INVALID_REQUEST',message:request.error}],
    scope:'static_build_preflight',
    executionEnabled:false,
    buildVerified:false
  };

  const structural=validateProjectFiles(files,{
    maxFiles:MAX_INPUT_FILES,
    maxTotalBytes:MAX_INPUT_BYTES
  });
  if(!structural.passed)return {
    passed:false,
    stage:'preflight',
    issues:structural.issues,
    structural,
    scope:'static_build_preflight',
    executionEnabled:false,
    buildVerified:false
  };

  const packageFile=files.find(file=>file.path==='package.json');
  if(!packageFile)return {
    passed:false,
    stage:'preflight',
    issues:[{code:'PACKAGE_JSON_REQUIRED'}],
    structural,
    scope:'static_build_preflight',
    executionEnabled:false,
    buildVerified:false
  };

  let pkg;
  try{pkg=JSON.parse(packageFile.content);}catch{
    return {
      passed:false,
      stage:'preflight',
      issues:[{code:'PACKAGE_JSON_INVALID'}],
      structural,
      scope:'static_build_preflight',
      executionEnabled:false,
      buildVerified:false
    };
  }
  if(!pkg||typeof pkg!=='object'||Array.isArray(pkg))return {
    passed:false,
    stage:'preflight',
    issues:[{code:'PACKAGE_JSON_NOT_OBJECT'}],
    structural,
    scope:'static_build_preflight',
    executionEnabled:false,
    buildVerified:false
  };
  if(!pkg.scripts||typeof pkg.scripts.build!=='string'||!pkg.scripts.build.trim())return {
    passed:false,
    stage:'preflight',
    issues:[{code:'BUILD_SCRIPT_MISSING'}],
    structural,
    scope:'static_build_preflight',
    executionEnabled:false,
    buildVerified:false
  };

  return {
    passed:true,
    stage:'preflight',
    issues:[],
    structural,
    scope:'static_build_preflight',
    executionEnabled:false,
    buildVerified:false,
    sandboxAvailable:false,
    nextStep:'A real build requires an explicitly configured isolated sandbox.'
  };
}
