import React,{useState} from 'react';

const API='https://baye-ai-gateway.onrender.com';

export default function AppBuilder(){
 const [prompt,setPrompt]=useState('');
 const [files,setFiles]=useState([]);
 const [summary,setSummary]=useState('');
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [preflight,setPreflight]=useState(null);
 const [selected,setSelected]=useState('');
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
   setNotice(data.passed?'Prévalidation statique réussie. Aucun build réel n’a été exécuté.': 'Prévalidation terminée : des points doivent être corrigés.');
  }catch(e){setError(e.message||'Prévalidation impossible.');}
  finally{setBusy(false);}
 }
 function updateFile(path,content){setFiles(current=>current.map(file=>file.path===path?{...file,content}:file));setPreflight(null);}
 async function copy(text){try{await navigator.clipboard.writeText(text);setNotice('Copié dans le presse-papiers.');}catch{setError('Copie indisponible sur cet appareil.');}}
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
   <div className="panel builderSummary"><div><p className="eyebrow">PROJET GÉNÉRÉ</p><h2>{summary}</h2><p>{files.length} fichier(s) dans le manifeste. Les fichiers restent dans cette session et ne sont pas enregistrés sur un compte.</p></div><button className="secondary" onClick={()=>copy(files.map(f=>'// '+f.path+'\n'+f.content).join('\n\n'))}>Copier le projet</button></div>
   <div className="builderFiles"><aside className="panel fileList"><div className="panelHead"><div><small>STRUCTURE</small><h2>Fichiers</h2></div><span>{files.length}</span></div>{files.map(file=><button key={file.path} className={selected===file.path?'fileItem selected':'fileItem'} onClick={()=>setSelected(file.path)}>{file.path}</button>)}</aside>
    <section className="panel fileEditor"><div className="panelHead"><div><small>APERÇU ET MODIFICATION</small><h2>{active?.path||'Sélectionnez un fichier'}</h2></div>{active&&<button className="secondary" onClick={()=>copy(active.content)}>Copier</button>}</div>
     {active&&<textarea className="codeEditor" aria-label={'Contenu de '+active.path} spellCheck="false" value={active.content} onChange={e=>updateFile(active.path,e.target.value)}/>}
    </section>
   </div>
   <div className="panel builderValidation"><div><p className="eyebrow">VÉRIFICATION / 03</p><h2>Prévalidation du projet</h2><p>Contrôle de structure uniquement : aucune installation, compilation ou exécution de code.</p></div><button className="primary" disabled={busy||!files.length} onClick={test}>{busy?'Vérification…':'Lancer la prévalidation ↗'}</button>
    {preflight&&<div className="preflightResult"><b>{preflight.passed?'Structure acceptée':'Points à corriger'}</b><p>{preflight.executionEnabled===false?'Exécution désactivée : aucun build réel n’a été lancé.':'Résultat de prévalidation reçu.'}</p>{Array.isArray(preflight.issues)&&preflight.issues.length>0&&<ul>{preflight.issues.map((issue,i)=><li key={i}>{issue.message||issue.code||'Point à vérifier'}</li>)}</ul>}</div>}
   </div>
  </>}
  <div className="hint quiet builderLimits"><p className="eyebrow">LIMITES ACTUELLES</p><p>Le Builder génère un manifeste de fichiers et vérifie sa structure. Il ne sauvegarde pas encore les projets dans un compte, n’installe pas les dépendances et ne compile ni n’exécute le code. Un adaptateur de sandbox sécurisé existe dans le code, mais il n’est pas activé ni relié à cette route ; aucun sandbox payant n’est lancé.</p></div>
 </section>;
}
