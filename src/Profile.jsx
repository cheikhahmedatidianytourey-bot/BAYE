import React,{useCallback,useEffect,useState} from 'react';

const TOKEN_KEY='baye.account.session';
const emptyUsage={text:{used:0,limit:30,remaining:30},image:{used:0,limit:3,remaining:3},video:{used:0,limit:0,remaining:0},agent:{used:0,limit:3,remaining:3}};

export default function Profile({api}){
 const [mode,setMode]=useState('login');
 const [email,setEmail]=useState('');
 const [password,setPassword]=useState('');
 const [account,setAccount]=useState(null);
 const [usage,setUsage]=useState(null);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [ready,setReady]=useState(false);

 const loadSession=useCallback(async(token)=>{
  const response=await fetch(api+'/api/accounts/me',{headers:{Authorization:'Bearer '+token}});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||'Session invalide.');
  const usageResponse=await fetch(api+'/api/subscription-usage',{headers:{Authorization:'Bearer '+token}});
  const usageData=await usageResponse.json().catch(()=>({}));
  if(!usageResponse.ok)throw new Error(usageData.error||'Lecture des quotas indisponible.');
  setAccount(data.account);
  setUsage(usageData);
 },[api]);

 useEffect(()=>{
  let active=true;
  const token=window.sessionStorage.getItem(TOKEN_KEY);
  if(!token){setReady(true);return;}
  (async()=>{try{await loadSession(token)}catch(e){window.sessionStorage.removeItem(TOKEN_KEY);if(active)setError(e.message||'Session expirée.')}finally{if(active)setReady(true)}})();
  return()=>{active=false};
 },[loadSession]);

 async function submit(event){
  event.preventDefault();if(busy)return;
  setBusy(true);setError('');setNotice('');
  try{
   const endpoint=mode==='register'?'/api/accounts/register':'/api/accounts/login';
   const response=await fetch(api+endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error||'Opération impossible.');
   if(mode==='register'){
    setMode('login');setPassword('');
    setNotice('Compte créé. Connectez-vous avec votre adresse et votre mot de passe.');
   }else{
    window.sessionStorage.setItem(TOKEN_KEY,data.token);
    window.dispatchEvent(new Event('baye:account-session-changed'));
    await loadSession(data.token);
    setPassword('');
   }
  }catch(e){setError(e.message||'Connexion impossible.')}
  finally{setBusy(false)}
 }

 async function logout(){
  const token=window.sessionStorage.getItem(TOKEN_KEY);
  setBusy(true);setError('');
  try{if(token)await fetch(api+'/api/accounts/logout',{method:'POST',headers:{Authorization:'Bearer '+token}})}
  catch{setNotice('Session locale fermée. La révocation serveur n’a pas pu être confirmée.')}
  finally{window.sessionStorage.removeItem(TOKEN_KEY);window.dispatchEvent(new Event('baye:account-session-changed'));setAccount(null);setUsage(null);setBusy(false);setNotice('Vous êtes déconnecté.')}
 }

 if(!ready)return <section className="workspace"><div className="pageHead"><p className="eyebrow">ESPACE PERSONNEL / 04</p><h1>Votre <em>espace</em></h1><p>Vérification de votre session…</p></div></section>;

 return <section className="workspace accountPanel">
  <div className="pageHead"><p className="eyebrow">ESPACE PERSONNEL / 04</p><h1>Votre <em>espace</em></h1><p>Créez votre compte BAYE ou connectez-vous pour consulter vos quotas mensuels persistants.</p></div>
  {account?<>
   <div className="panel">
    <div className="avatar">B</div><p className="eyebrow">SESSION CONNECTÉE</p><h2>{account.email}</h2>
    <p className="accountMeta">Offre : <strong>{String(account.plan||'free').toUpperCase()}</strong><br/>Session active dans cet onglet. Le jeton n’est pas conservé dans le stockage permanent du navigateur.</p>
    <div className="accountActions"><button className="accountSecondary" onClick={logout} disabled={busy}>{busy?'Déconnexion…':'Se déconnecter'}</button></div>
   </div>
   <div className="panel"><p className="eyebrow">QUOTAS MENSUELS</p><h2>Votre utilisation</h2>
    <div className="quotaGrid">{['text','image','video','agent'].map(type=>{const item=usage?.usage?.[type]||emptyUsage[type];return <div className="quotaItem" key={type}><small>{({text:'Texte',image:'Images',video:'Vidéos',agent:'Agent'})[type]}</small><b>{item.used} / {item.limit}</b><small>{item.remaining} restant(s)</small></div>})}</div>
    <p className="accountMeta">Période : {usage?.period||'—'}. Les quotas affichés proviennent du stockage PostgreSQL lorsque la base est configurée. Les paiements et changements d’offre restent désactivés.</p>
   </div>
  </>:<div className="panel">
   <p className="eyebrow">COMPTE BAYE</p><h2>{mode==='register'?'Créer un compte':'Connexion'}</h2>
   <form className="accountForm" onSubmit={submit}>
    <label>Adresse e-mail<input type="email" autoComplete="email" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} placeholder="vous@exemple.com"/></label>
    <label>Mot de passe<input type="password" autoComplete={mode==='register'?'new-password':'current-password'} required minLength={mode==='register'?12:1} maxLength={200} value={password} onChange={e=>setPassword(e.target.value)} placeholder={mode==='register'?'12 caractères minimum':'Votre mot de passe'}/></label>
    <div className="accountActions"><button className="primary" type="submit" disabled={busy}>{busy?'Veuillez patienter…':mode==='register'?'Créer mon compte':'Se connecter'}</button><button className="accountSecondary" type="button" onClick={()=>{setMode(mode==='register'?'login':'register');setError('');setNotice('')}}>{mode==='register'?'J’ai déjà un compte':'Créer un compte'}</button></div>
   </form>
   <p className="accountMeta">Un mot de passe de 12 à 200 caractères est requis à l’inscription. La création de compte nécessite que PostgreSQL soit configuré côté serveur.</p>
  </div>}
  {error&&<div className="accountError" role="alert">{error}</div>}
  {notice&&<div className="accountSuccess" role="status">{notice}</div>}
  <div className="panel"><p className="eyebrow">TRANSPARENCE</p><p className="accountMeta">Les quotas de compte sont persistés côté serveur. L’absence de session conserve le mode de quotas temporaire existant. Les offres payantes ne sont pas activables ici : aucun paiement n’est déclenché.</p></div>
 </section>;
}
