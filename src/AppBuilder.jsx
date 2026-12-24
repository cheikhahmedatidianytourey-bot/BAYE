import React,{useEffect,useState} from 'react';

const API='https://baye-ai-gateway.onrender.com';

export default function AppBuilder({initialPrompt=''}){
 const [prompt,setPrompt]=useState('');
 const [files,setFiles]=useState([]);
 const [summary,setSummary]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [preflight,setPreflight]=useState(null);
 const [selected,setSelected]=useState('');
 useEffect(()=>{if(typeof initialPrompt==='string'&&initialPrompt.trim()){setPrompt(initialPrompt);setFiles([]);setSummary('');setError('');setNotice('')}},[initialPrompt]);
 async function request(path,body){
  const response=await fetch(API+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'La demande a échoué (HTTP '+response.status+').');
  return data;
 }
 async function generate(){
  if(!prompt.trim()||busy)return;
  setBusy(true);setError('');setNotice('');setPreflight(null);setFiles([]);
  try{
   const data=await request('/api/projects/generate',{prompt:prompt.trim()});
   if(!data.passed||!Array.isArray(data.files))throw new Error('Le manifeste reçu n’a pas passé la validation.');
   setFiles(data.files);setSummary(data.summary||'Projet généré');setSelected(data.files[0]?.path||'');
   setNotice('Manifeste généré et validation structurelle réussie. Aucun code n’a été exécuté.');
  }catch(e){setError(e.message||'Génération impossible.');}
  finally{setBusy(false);}
 }
 async function test(){
  if(!files.length||busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const data=await request('/api/projects/build-test',{files});
   setPreflight(data);
   setNotice(data.buildVerified===true?'Build réel exécuté dans le sandbox et vérifié avec nettoyage confirmé.':data.executionEnabled===false?'Prévalidation structurelle réussie. Aucun build réel exécuté (sandbox désactivé).':data.passed?'Test de build terminé. Consultez les preuves retournées.':'Test terminé : des points doivent être corrigés.');
  }catch(e){setError(e.message||'Prévalidation impossible.');}
  finally{setBusy(false);}
 }
 function updateFile(path,content){setFiles(current=>current.map(file=>file.path===path?{...file,content}:file));setPreflight(null);}
 async function copy(text){try{await navigator.clipboard.writeText(text);setNotice('Copié dans le presse-papiers.');}catch{setError('Copie indisponible sur cet appareil.');}}
 async function downloadProject(){
  if(!files.length)return;
  try{
   const encoder=new TextEncoder();const entries=files.map(file=>({name:encoder.encode(file.path),data:encoder.encode(file.content)}));
   const crcTable=Array.from({length:256},(_,n)=>{let x=n;for(let k=0;k<8;k++)x=(x&1)?(0xedb88320^(x>>>1)):(x>>>1);return x>>>0;});
   const crc=data=>{let x=0xffffffff;for(const b of data)x=crcTable[(x^b)&255]^(x>>>8);return (x^0xffffffff)>>>0;};
   const chunks=[],central=[];let offset=0;
   const u16=n=>[n&255,(n>>>8)&255],u32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255];
   for(const entry of entries){const checksum=crc(entry.data),local=[0x50,0x4b,3,4,...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(checksum),...u32(entry.data.length),...u32(entry.data.length),...u16(entry.name.length),...u16(0),...entry.name];chunks.push(new Uint8Array(local),entry.data);const record=[0x50,0x4b,1,2,...u16(20),...u16(20),...u16(0),...u16(0),...u16(0),...u16(0),...u32(checksum),...u32(entry.data.length),...u32(entry.data.length),...u16(entry.name.length),...u16(0),...u16(0),...u16(0),...u16(0),...u32(0),...u32(offset),...entry.name];central.push(new Uint8Array(record));offset+=local.length+entry.data.length;}
   const centralSize=central.reduce((s,b)=>s+b.length,0),end=new Uint8Array([0x50,0x4b,5,6,...u16(0),...u16(0),...u16(entries.length),...u16(entries.length),...u32(centralSize),...u32(offset),...u16(0)]);const blob=new Blob([...chunks,...central,end],{type:'application/zip'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='baye-project.zip';link.style.display='none';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('Archive ZIP téléchargée.');
  }catch{setError('Export ZIP impossible sur cet appareil.');}
 }
 const active=files.find(file=>file.path===selected);
 return <section className="workspace builderWorkspace">
  <div className="pageHead"><p className="eyebrow">ATELIER LOGICIEL / 04</p><h1>BAYE <em>Builder</em></h1><p>Transformez une description en structure de projet, examinez les fichiers et lancez une prévalidation.</p></div>
  <div className="panel builderPrompt"><div className="panelHead"><div><small>NOUVEAU PROJET</small><h2>Que voulez-vous construire ?</h2></div><span>01 / 03</span></div>
   <label htmlFor="builderPrompt">Décrivez votre application</label>
   <textarea id="builderPrompt" rows="5" maxLength="4000" value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Ex. : crée une application de gestion de bibliothèque avec une page d’accueil, un catalogue filtrable et un formulaire d’ajout de livre."/>
   <div className="inputFoot"><span>{prompt.length} / 4 000 caractères</span><span>Ne saisissez aucune donnée sensible.</span></div>
   <button className="primary wide" disabled={!prompt.trim()||busy} onClick={generate}>{busy?'BAYE construit la structure…':'Générer le projet ↗'}</button>
  </div>
  {error&&<div className="error" role="alert"><b>Une étape a échoué</b><p>{error}</p></div>}
  {notice&&<div className="info builderNotice" role="status">{notice}</div>}
  {files.length>0&&<>
   <div className="panel builderSummary"><div><p className="eyebrow">PROJET GÉNÉRÉ</p><h2>{summary}</h2><p>{files.length} fichier(s) dans le manifeste. Les fichiers restent dans cette session et ne sont pas enregistrés sur un compte.</p></div><button className="secondary" onClick={()=>copy(files.map(f=>'// '+f.path+'\n'+f.content).join('\n\n'))}>Copier le projet</button><button className="primary" onClick={downloadProject}>Télécharger ZIP</button></div>
   <div className="builderFiles"><aside className="panel fileList"><div className="panelHead"><div><small>STRUCTURE</small><h2>Fichiers</h2></div><span>{files.length}</span></div>{files.map(file=><button key={file.path} className={selected===file.path?'fileItem selected':'fileItem'} onClick={()=>setSelected(file.path)}>{file.path}</button>)}</aside>
    <section className="panel fileEditor"><div className="panelHead"><div><small>APERÇU ET MODIFICATION</small><h2>{active?.path||'Sélectionnez un fichier'}</h2></div>{active&&<button className="secondary" onClick={()=>copy(active.content)}>Copier</button>}</div>
     {active&&<textarea className="codeEditor" aria-label={'Contenu de '+active.path} spellCheck="false" value={active.content} onChange={e=>updateFile(active.path,e.target.value)}/>}
    </section>
   </div>
   <div className="panel builderValidation"><div><p className="eyebrow">VÉRIFICATION / 03</p><h2>Prévalidation du projet</h2><p>Contrôle de structure, puis test de compilation isolé si le sandbox est configuré et activé sur le serveur.</p></div><button className="primary" disabled={busy||!files.length} onClick={test}>{busy?'Vérification…':'Lancer la prévalidation ↗'}</button>
    {preflight&&<div className="preflightResult"><b>{preflight.buildVerified===true?'Build réel réussi':preflight.passed?'Structure acceptée':'Points à corriger'}</b><p>{preflight.buildVerified===true?'Compilation exécutée dans un sandbox isolé. Nettoyage confirmé.':preflight.executionEnabled===false?'Sandbox désactivé : seule la prévalidation statique a été effectuée.':preflight.stage==='build'?'Build sandbox : '+(preflight.passed?'succès':'échec')+'. Nettoyage : '+(preflight.cleanupConfirmed?'confirmé':'non confirmé')+'.':'Résultat de vérification reçu.'}</p>{Array.isArray(preflight.issues)&&preflight.issues.length>0&&<ul>{preflight.issues.map((issue,i)=><li key={i}>{issue.message||issue.code||'Point à vérifier'}</li>)}</ul>}{typeof preflight.stdout==='string'&&preflight.stdout&&<pre>{preflight.stdout}</pre>}{typeof preflight.stderr==='string'&&preflight.stderr&&<pre>{preflight.stderr}</pre>}</div>}
   </div>
  </>}
  <div className="hint quiet builderLimits"><p className="eyebrow">LIMITES ACTUELLES</p><p>Le Builder génère un manifeste de fichiers et permet un test de build dans un sandbox isolé lorsque celui-ci est activé et configuré. Les projets ne sont pas encore sauvegardés dans un compte. En mode sandbox désactivé, seule la prévalidation structurelle est disponible.</p></div>
 </section>;
}
