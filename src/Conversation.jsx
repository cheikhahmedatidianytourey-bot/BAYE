import React,{useEffect,useRef,useState} from 'react';

function speakText(text){
  if(!('speechSynthesis' in window)||typeof window.SpeechSynthesisUtterance!=='function')return false;
  window.speechSynthesis.cancel();
  const utterance=new window.SpeechSynthesisUtterance(text);
  utterance.lang='fr-FR';
  utterance.rate=1;
  utterance.pitch=1;
  window.speechSynthesis.speak(utterance);
  return true;
}

export default function Conversation({api}){
  const [messages,setMessages]=useState([]);
  const [draft,setDraft]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [voiceState,setVoiceState]=useState('idle');
  const [speakingIndex,setSpeakingIndex]=useState(-1);
  const recognitionRef=useRef(null);
  const endRef=useRef(null);

  useEffect(()=>{endRef.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,busy]);

  useEffect(()=>()=>{recognitionRef.current?.stop?.();if('speechSynthesis' in window)window.speechSynthesis.cancel();},[]);

  async function send(){
    const content=draft.trim();
    if(!content||busy)return;
    const next=[...messages,{role:'user',content}].slice(-15);
    setMessages(next);
    setDraft('');
    setBusy(true);
    setError('');
    try{
      const response=await fetch(api+'/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:next})});
      const data=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(data.error||'La réponse de BAYE est indisponible.');
      if(typeof data.result!=='string'||!data.result.trim())throw new Error('BAYE a retourné une réponse vide.');
      setMessages(current=>[...current,{role:'assistant',content:data.result,qualityEvaluation:data.qualityEvaluation||null}].slice(-14));
    }catch(err){setError(err.message||'Connexion impossible.');}
    finally{setBusy(false);}
  }

  function startVoice(){
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Recognition){setError('La saisie vocale n’est pas prise en charge par ce navigateur. Utilise le clavier ou un navigateur compatible.');return;}
    setError('');
    recognitionRef.current?.stop?.();
    const recognition=new Recognition();
    recognition.lang='fr-FR';
    recognition.continuous=false;
    recognition.interimResults=false;
    recognition.onstart=()=>setVoiceState('listening');
    recognition.onresult=event=>{
      const transcript=event.results?.[0]?.[0]?.transcript;
      if(transcript)setDraft(current=>(current?current+' ':'')+transcript);
    };
    recognition.onerror=event=>{setError(event.error==='not-allowed'?'Autorise le microphone dans les paramètres du navigateur.':'La reconnaissance vocale a échoué. Réessaie ou utilise le clavier.');setVoiceState('idle');};
    recognition.onend=()=>setVoiceState('idle');
    recognitionRef.current=recognition;
    try{recognition.start();}catch{setVoiceState('idle');setError('Le microphone ne peut pas démarrer. Réessaie.');}
  }

  function stopVoice(){recognitionRef.current?.stop?.();setVoiceState('idle');}
  function exportConversation(){
    if(!messages.length)return;
    const transcript=messages.map(message=>(message.role==='assistant'?'BAYE':'Vous')+'\n'+message.content).join('\n\n');
    try{const blob=new Blob([transcript],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='baye-conversation.txt';link.style.display='none';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{setError('Export de la discussion indisponible sur cet appareil.');}
  }
  function readAloud(text,index){
    if(speakingIndex===index){window.speechSynthesis?.cancel?.();setSpeakingIndex(-1);return;}
    if(!speakText(text)){setError('La lecture vocale n’est pas prise en charge par ce navigateur.');return;}
    setSpeakingIndex(index);
    window.speechSynthesis.onend=()=>setSpeakingIndex(-1);
    window.speechSynthesis.onerror=()=>setSpeakingIndex(-1);
  }

  return <section className="conversationWorkspace">
    <header className="conversationHero">
      <div className="conversationOrb" aria-hidden="true"><span> B </span><i/><b/></div>
      <div><p className="eyebrow">BAYE · CONVERSATION INTELLIGENTE</p><h1>Parlons <em>autrement.</em></h1><p>Une discussion continue, avec texte et voix. Pose une question, approfondis une idée ou parle directement à BAYE.</p></div>
      <div className="conversationHeaderActions">{messages.length>0&&<button className="newConversation" onClick={exportConversation}>Exporter .TXT ↓</button>}<button className="newConversation" onClick={()=>{setMessages([]);setError('');setDraft('');window.speechSynthesis?.cancel?.();}}>Nouvelle discussion ↻</button></div>
    </header>
    <div className="conversationFrame">
      <div className="conversationTop"><span><i/> SESSION ACTIVE</span><small>HISTORIQUE CONSERVÉ DANS CETTE SESSION</small></div>
      <div className="conversationMessages" aria-live="polite">
        {messages.length===0&&<div className="conversationWelcome"><div className="welcomePulse">✧</div><h2>Je t’écoute.</h2><p>Commence par écrire ou utiliser le microphone. BAYE répondra dans le fil de la discussion.</p><div className="suggestionPrompts"><button onClick={()=>setDraft('Aide-moi à développer une idée de projet réaliste.')}>Développer une idée <span>↗</span></button><button onClick={()=>setDraft('Explique-moi ce sujet simplement, puis approfondis.')}>Apprendre quelque chose <span>↗</span></button><button onClick={()=>setDraft('Aide-moi à analyser un problème et trouver des solutions.')}>Résoudre un problème <span>↗</span></button></div></div>}
        {messages.map((message,index)=><article key={index} className={'chatMessage '+message.role}>
          <div className="chatAvatar">{message.role==='assistant'?'B':'VOUS'}</div>
          <div className="chatBubble"><div className="chatRole">{message.role==='assistant'?'BAYE':'VOUS'}</div><div className="chatContent">{message.content}</div>
            {message.role==='assistant'&&message.qualityEvaluation&&<div className="chatQuality hint quiet"><small>SCREENING QUALITÉ BAYE · HEURISTIQUE</small><p>Indicateur non factuel, ne certifie pas la véracité.</p>{message.qualityEvaluation.score!==undefined&&<p>Score indicatif : {message.qualityEvaluation.score}</p>}{message.qualityEvaluation.issues?.length>0&&<ul>{message.qualityEvaluation.issues.map((item,i)=><li key={i}>{typeof item==='string'?item:JSON.stringify(item)}</li>)}</ul>}</div>}\n            {message.role==='assistant'&&<div className="chatActions"><button onClick={()=>readAloud(message.content,index)}>{speakingIndex===index?'■ Arrêter':'◖ Écouter'}</button><button onClick={()=>{navigator.clipboard?.writeText(message.content).catch(()=>setError('Copie indisponible.'));}}>Copier</button></div>}
          </div>
        </article>)}
        {busy&&<div className="chatThinking"><span className="chatAvatar">B</span><div><b>BAYE réfléchit</b><i/><i/><i/></div></div>}
        <div ref={endRef}/>
      </div>
      {error&&<div className="chatError" role="alert">{error}<button onClick={()=>setError('')}>Fermer</button></div>}
      <div className="composer">
        <button className={'voiceButton '+(voiceState==='listening'?'listening':'')} onClick={voiceState==='listening'?stopVoice:startVoice} aria-label={voiceState==='listening'?'Arrêter le microphone':'Dicter un message'}>{voiceState==='listening'?'■':'🎙'}</button>
        <textarea value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send();}}} rows={1} placeholder={voiceState==='listening'?'Je vous écoute…':'Écris ton message à BAYE…'} aria-label="Message à BAYE"/>
        <button className="sendButton" onClick={send} disabled={!draft.trim()||busy} aria-label="Envoyer le message">↑</button>
      </div>
      <div className="composerFoot"><span>{voiceState==='listening'?'MICROPHONE ACTIF · PARLE MAINTENANT':'ENTRÉE POUR ENVOYER · MAJ + ENTRÉE POUR UNE LIGNE'}</span><span>VOIX SYNTHÉTISÉE PAR LE NAVIGATEUR</span></div>
    </div>
    <p className="conversationDisclosure">La conversation est conservée uniquement dans l’état de cette page : elle disparaît au rechargement. La saisie vocale utilise la reconnaissance vocale disponible dans le navigateur ; la lecture utilise sa synthèse vocale. La disponibilité et la qualité dépendent de l’appareil et du navigateur.</p>
  </section>;
}
