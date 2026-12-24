import React,{useEffect,useRef,useState} from 'react';
import BayePlusMenu from './components/BayePlusMenu.jsx';
import {describeChatOrigin} from './chat-origin.js';
import {requestChat} from './chat-request.js';
// Conversation endpoint: POST /api/chat (transport and timeout are centralized in requestChat).

const VOICE_LANGUAGES=[
  {code:'fr-FR',label:'Français'},
  {code:'en-US',label:'English'},
  {code:'wo-SN',label:'Wolof · expérimental'},
  {code:'ff-SN',label:'Pulaar · expérimental'},
  {code:'bm-ML',label:'Bambara · expérimental'},
];

export default function Conversation({api,onCreateImage}){
  const [messages,setMessages]=useState([]);
  const [draft,setDraft]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [voiceState,setVoiceState]=useState('idle');
  const [speakingIndex,setSpeakingIndex]=useState(-1);
  const [voiceLanguage,setVoiceLanguage]=useState('fr-FR');
  const [voiceMode,setVoiceMode]=useState(()=>{try{return localStorage.getItem('baye.voiceMode')||'text'}catch{return 'text'}});
  const recognitionRef=useRef(null);
  const draftBaseRef=useRef('');
  const endRef=useRef(null);
  const sendingRef=useRef(false);

  useEffect(()=>{endRef.current?.scrollIntoView({behavior:'auto',block:'end'});},[messages,busy]);
  useEffect(()=>{try{localStorage.setItem('baye.voiceMode',voiceMode)}catch{}},[voiceMode]);

  useEffect(()=>()=>{recognitionRef.current?.stop?.();if('speechSynthesis' in window)window.speechSynthesis.cancel();},[]);

  function stopSpeaking(){
    if('speechSynthesis' in window)window.speechSynthesis.cancel();
    setSpeakingIndex(-1);
  }

  function speakText(value,index=-1){
    if(!('speechSynthesis' in window)||typeof window.SpeechSynthesisUtterance!=='function'){
      setError('La lecture vocale n’est pas prise en charge par ce navigateur.');
      return false;
    }
    window.speechSynthesis.cancel();
    const utterance=new window.SpeechSynthesisUtterance(value);
    utterance.lang=voiceLanguage;
    utterance.rate=1;
    utterance.pitch=1;
    const voices=window.speechSynthesis.getVoices?.()||[];
    const languagePrefix=voiceLanguage.split('-')[0].toLowerCase();
    const matchingVoice=voices.find(voice=>voice.lang?.toLowerCase()===voiceLanguage.toLowerCase())
      ||voices.find(voice=>voice.lang?.toLowerCase().startsWith(languagePrefix));
    if(matchingVoice)utterance.voice=matchingVoice;
    utterance.onend=()=>setSpeakingIndex(-1);
    utterance.onerror=()=>setSpeakingIndex(-1);
    setSpeakingIndex(index);
    window.speechSynthesis.speak(utterance);
    return true;
  }

  async function send(){
    const content=draft.trim();
    if(!content||busy||sendingRef.current)return;
    sendingRef.current=true;
    recognitionRef.current?.stop?.();
    setVoiceState('idle');
    stopSpeaking();
    // The API accepts at most 15 messages and requires the history to start with a user turn.
    let history=messages.slice(-14);if(history.at(-1)?.role==='user')history=history.slice(0,-1);while(history[0]?.role!=='user')history=history.slice(1);const next=[...history,{role:'user',content}];
    setMessages(next);
    setDraft('');
    setBusy(true);
    setError('');
    try{
      const data=await requestChat(api,next);
      setMessages(current=>[...current,{role:'assistant',content:data.result,qualityEvaluation:data.qualityEvaluation||null,origin:describeChatOrigin(data)}].slice(-16));
      if(voiceMode!=='text')speakText(data.result);
    }catch(err){setDraft(content);setError((err.message||'Connexion impossible.')+' Ton message a été conservé pour réessayer.');}
    finally{sendingRef.current=false;setBusy(false);}
  }

  function startVoice(){
    const Recognition=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(!Recognition){setError('La saisie vocale n’est pas prise en charge par ce navigateur. Tu peux continuer au clavier.');return;}
    setError('');
    stopSpeaking();
    recognitionRef.current?.stop?.();
    draftBaseRef.current=draft.trim();
    const recognition=new Recognition();
    recognition.lang=voiceLanguage;
    recognition.continuous=false;
    recognition.interimResults=true;
    recognition.onstart=()=>setVoiceState('listening');
    recognition.onresult=event=>{
      let transcript='';
      for(let i=0;i<event.results.length;i++){
        const part=event.results[i]?.[0]?.transcript;
        if(part)transcript+=part+' ';
      }
      const combined=[draftBaseRef.current,transcript.trim()].filter(Boolean).join(' ');
      if(combined)setDraft(combined);
    };
    recognition.onerror=event=>{
      const messages={
        'not-allowed':'Autorise le microphone dans les paramètres du navigateur.',
        'service-not-allowed':'Le service de reconnaissance vocale est bloqué par le navigateur.',
        'no-speech':'Aucune parole détectée. Réessaie.',
        'audio-capture':'Aucun microphone utilisable n’a été détecté.',
        'network':'Le service de reconnaissance vocale a rencontré une erreur réseau.',
      };
      setError(messages[event.error]||'La reconnaissance vocale a échoué. Réessaie ou utilise le clavier.');
      setVoiceState('idle');
    };
    recognition.onend=()=>setVoiceState('idle');
    recognitionRef.current=recognition;
    try{recognition.start();}
    catch{setVoiceState('idle');setError('Le microphone ne peut pas démarrer. Vérifie son autorisation.');}
  }

  function stopVoice(){
    try{recognitionRef.current?.stop?.();}catch{}
    setVoiceState('idle');
  }

  function exportConversation(){
    if(!messages.length)return;
    const transcript=messages.map(message=>(message.role==='assistant'?'BAYE':'Vous')+'\n'+message.content).join('\n\n');
    try{
      const blob=new Blob([transcript],{type:'text/plain;charset=utf-8'});
      const url=URL.createObjectURL(blob);
      const link=document.createElement('a');
      link.href=url;link.download='baye-conversation.txt';link.style.display='none';
      document.body.appendChild(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch{setError('Export de la discussion indisponible sur cet appareil.');}
  }

  function readAloud(value,index){
    if(speakingIndex===index){stopSpeaking();return;}
    speakText(value,index);
  }

  return <section className={'conversationWorkspace voiceMode-'+voiceMode}>
    <header className="conversationHero">
      <div className="conversationOrb" aria-hidden="true"><span> B </span><i/><b/></div>
      <div><p className="eyebrow">BAYE · CONVERSATION INTELLIGENTE</p><h1>Parlons <em>autrement.</em></h1><p>Une discussion continue, avec texte et voix. Pose une question, approfondis une idée ou parle directement à BAYE.</p></div>
      <div className="conversationHeaderActions">{messages.length>0&&<button className="newConversation" onClick={exportConversation}>Exporter .TXT ↓</button>}<button className="newConversation" onClick={()=>{setMessages([]);setError('');setDraft('');stopSpeaking();stopVoice();}}>Nouvelle discussion ↻</button></div>
    </header>
    <div className="conversationFrame">
      <div className="conversationTop"><span><i/> SESSION ACTIVE</span><small>HISTORIQUE CONSERVÉ DANS CETTE SESSION</small></div>
      <div className="conversationMessages" aria-live="polite">
        {messages.length===0&&<div className="conversationWelcome"><div className="welcomePulse">✧</div><h2>Je t’écoute.</h2><p>Commence par écrire ou utiliser le microphone. BAYE répondra dans le fil de la discussion.</p><div className="suggestionPrompts"><button onClick={()=>setDraft('Aide-moi à développer une idée de projet réaliste.')}>Développer une idée <span>↗</span></button><button onClick={()=>setDraft('Explique-moi ce sujet simplement, puis approfondis.')}>Apprendre quelque chose <span>↗</span></button><button onClick={()=>setDraft('Aide-moi à analyser un problème et trouver des solutions.')}>Résoudre un problème <span>↗</span></button></div></div>}
        {messages.map((message,index)=><article key={index} className={'chatMessage '+message.role}>
          <div className="chatAvatar">{message.role==='assistant'?'B':'VOUS'}</div>
          <div className="chatBubble"><div className="chatRole">{message.role==='assistant'?'BAYE':'VOUS'}</div>{message.role==='assistant'&&message.origin&&<div className={'chatOrigin '+message.origin.tone}><b>{message.origin.label}</b><small>{message.origin.detail}</small></div>}<div className="chatContent" aria-label={voiceMode==='voice'?'Message disponible en lecture vocale':undefined}>{message.content}</div>
            {message.role==='assistant'&&message.qualityEvaluation&&<div className="chatQuality hint quiet"><small>SCREENING QUALITÉ BAYE · HEURISTIQUE</small><p>Indicateur non factuel, ne certifie pas la véracité.</p>{message.qualityEvaluation.findings?.length>0&&<ul>{message.qualityEvaluation.findings.map((item,i)=><li key={i}>{typeof item==='string'?item:JSON.stringify(item)}</li>)}</ul>}</div>}
            {message.role==='assistant'&&<div className="chatActions"><button onClick={()=>readAloud(message.content,index)}>{speakingIndex===index?'■ Arrêter':'◖ Écouter'}</button><button onClick={()=>{navigator.clipboard?.writeText(message.content).catch(()=>setError('Copie indisponible.'));}}>Copier</button></div>}
          </div>
        </article>)}
        {busy&&<div className="chatThinking"><span className="chatAvatar">B</span><div><b>BAYE réfléchit</b><i/><i/><i/></div></div>}
        <div ref={endRef}/>
      </div>
      {error&&<div className="chatError" role="alert">{error}<button onClick={()=>setError('')}>Fermer</button></div>}
      <div className="voiceSettings voiceModeSettings">
        <div className="voiceModeHeader"><b>BAYE VOICE</b><small>{voiceMode==='text'?'MODE TEXTE':voiceMode==='hybrid'?'MODE HYBRIDE':'MODE VOCAL'}</small></div>
        <div className="voiceModeChoices" role="group" aria-label="Mode vocal">
          <button type="button" className={voiceMode==='text'?'selected':''} aria-pressed={voiceMode==='text'} onClick={()=>setVoiceMode('text')}>Texte</button>
          <button type="button" className={voiceMode==='hybrid'?'selected':''} aria-pressed={voiceMode==='hybrid'} onClick={()=>setVoiceMode('hybrid')}>Texte + voix</button>
          <button type="button" className={voiceMode==='voice'?'selected':''} aria-pressed={voiceMode==='voice'} onClick={()=>setVoiceMode('voice')}>Voix</button>
        </div>
        <label htmlFor="bayeVoiceLanguage">Langue</label>
        <select id="bayeVoiceLanguage" value={voiceLanguage} onChange={event=>setVoiceLanguage(event.target.value)}>
          {VOICE_LANGUAGES.map(language=><option key={language.code} value={language.code}>{language.label}</option>)}
        </select>
        <small className="voiceModeHint">{voiceMode==='text'?'Réponses écrites uniquement.':voiceMode==='hybrid'?'BAYE affiche et prononce ses réponses.':'BAYE prononce ses réponses ; le texte est masqué.'}</small>
      </div>
      <div className="composer">
        <BayePlusMenu onCreateImage={()=>onCreateImage?.(draft.trim())}/>
        <button className={'voiceButton '+(voiceState==='listening'?'listening':'')} onClick={voiceState==='listening'?stopVoice:startVoice} aria-label={voiceState==='listening'?'Arrêter le microphone':'Dicter un message'}>{voiceState==='listening'?'■':'🎙'}</button>
        <textarea value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send();}}} rows={1} placeholder={voiceState==='listening'?'Je vous écoute…':'Écris ton message à BAYE…'} aria-label="Message à BAYE"/>
        <button type="button" className="sendButton" onClick={()=>{void send()}} disabled={!draft.trim()||busy} aria-label="Envoyer le message">↑</button>
      </div>
      <div className="composerFoot"><span>{voiceState==='listening'?'MICROPHONE ACTIF · PARLE MAINTENANT':'ENTRÉE POUR ENVOYER · MAJ + ENTRÉE POUR UNE LIGNE'}</span><span>VOIX DU NAVIGATEUR · QUALITÉ SELON APPAREIL ET LANGUE</span></div>
    </div>
    <p className="conversationDisclosure">La saisie vocale et la lecture utilisent les fonctions disponibles dans le navigateur. Les langues expérimentales peuvent ne pas être prises en charge. Cette version n'utilise pas encore de moteur vocal propriétaire ni de diffusion audio en continu.</p>
  </section>;
}
