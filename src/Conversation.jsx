import React,{useEffect,useRef,useState} from 'react';
import BayePlusMenu from './components/BayePlusMenu.jsx';
import {requestChat} from './chat-request.js';
import {prepareChatMediaFile,CHAT_MEDIA_LIMITS} from './chat-media.js';
// Conversation endpoint: POST /api/chat (transport and timeout are centralized in requestChat).

const VOICE_LANGUAGES=[
  {code:'fr-FR',label:'Français'},
  {code:'en-US',label:'English'},
  {code:'wo-SN',label:'Wolof · expérimental'},
  {code:'ff-SN',label:'Pulaar · expérimental'},
  {code:'bm-ML',label:'Bambara · expérimental'},
];

export default function Conversation({api,kind='Conversation',onKindChange,onCreateImage,onOpenModule,visionConfigured=false,visionStatusKnown=false}){
  const [messages,setMessages]=useState([]);
  const [draft,setDraft]=useState('');
  const [attachments,setAttachments]=useState([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [voiceState,setVoiceState]=useState('idle');
  const [speakingIndex,setSpeakingIndex]=useState(-1);
  const [voiceLanguage,setVoiceLanguage]=useState('fr-FR');
  const [autoRead,setAutoRead]=useState(false);
  const recognitionRef=useRef(null);
  const draftBaseRef=useRef('');
  const endRef=useRef(null);
  const sendingRef=useRef(false);

  useEffect(()=>{endRef.current?.scrollIntoView({behavior:'auto',block:'end'});},[messages,busy]);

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
    if((!content&&!attachments.length)||busy||sendingRef.current)return;
    sendingRef.current=true;
    const selectedAttachments=attachments;
    setBusy(true);
    setError('');
    try{
      recognitionRef.current?.stop?.();
      setVoiceState('idle');
      stopSpeaking();
      const mediaFrames=selectedAttachments.flatMap(item=>item.frames);
      const userContent=mediaFrames.length
        ? [{type:'text',text:content||'Analyse les médias joints et décris les éléments observables.'},...mediaFrames.map(url=>({type:'image_url',image_url:{url,detail:'low'}}))]
        : content;
      let history=messages.slice(-14);
      if(history.at(-1)?.role==='user')history=history.slice(0,-1);
      while(history.length>0&&history[0]?.role!=='user')history=history.slice(1);
      const apiHistory=history.map(message=>{
        const messageContent=message.apiContent||message.content;
        // Do not resend previously attached binary data URLs on every subsequent turn.
        return {role:message.role,content:message.role==='user'&&Array.isArray(messageContent)?message.content:messageContent};
      });
      const next=[...apiHistory,{role:'user',content:userContent}];
      const displayContent=content||'Médias joints pour analyse';
      const userMessage={role:'user',content:displayContent,attachments:selectedAttachments,apiContent:userContent};
      setMessages([...history,userMessage].slice(-16));
      setDraft('');
      setAttachments([]);
      const data=await requestChat(api,next,{kind});
      setMessages(current=>[...current,{role:'assistant',content:data.result,qualityEvaluation:data.qualityEvaluation||null,handoff:data.handoff||null}].slice(-16));
      if(autoRead)speakText(data.result);
    }catch(err){
      setDraft(content);
      setAttachments(selectedAttachments);
      setError((err.message||'Connexion impossible.')+' Ton message et ses médias ont été conservés pour réessayer.');
    }
    finally{sendingRef.current=false;setBusy(false);}
  }

  async function pickMedia(files){
    setError('');
    const prepared=[];
    let frameCount=attachments.reduce((count,item)=>count+item.frames.length,0);
    try{
      for(const file of files){
        const item=await prepareChatMediaFile(file);
        if(frameCount+item.frames.length>CHAT_MEDIA_LIMITS.maxFramesPerMessage){
          throw new Error('Limite atteinte : BAYE accepte au maximum cinq images ou images extraites de vidéo par message.');
        }
        frameCount+=item.frames.length;
        prepared.push(item);
      }
      setAttachments(current=>[...current,...prepared]);
    }catch(err){
      setError(err.message||'Impossible de préparer ce média.');
    }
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

  function startNewConversation(){
    if(busy||sendingRef.current)return;
    const hasContent=messages.length>0||Boolean(draft.trim())||attachments.length>0;
    if(hasContent&&!window.confirm('Commencer une nouvelle discussion ? Les messages, le brouillon et les médias en attente seront effacés. Exporte d’abord les messages si tu souhaites les conserver.'))return;
    setMessages([]);
    setDraft('');
    setAttachments([]);
    setError('');
    stopSpeaking();
    stopVoice();
  }

  return <section className="conversationWorkspace futureConversation">
    <div className="futureAmbient" aria-hidden="true"/>
    <header className="conversationHero futureHero">
      <div className="conversationOrb futureOrb" aria-hidden="true"><span>∞</span><i/><b/></div>
      <div className="futureHeroCopy">
        <p className="eyebrow">WEMAD / BAYE INTELLIGENCE</p>
        <h1>Votre espace <em>de pensée.</em></h1>
        <p>Un dialogue continu pour explorer, comprendre, imaginer et construire. Une seule conversation au cœur de BAYE.</p>
        <div className="futureHeroMeta"><span><i/> CONVERSATION UNIFIÉE</span><span>CORE / 01</span></div>
      </div>
      <div className="conversationHeaderActions futureHeaderActions">
        {messages.length>0&&<button type="button" className="newConversation futureActionSecondary" onClick={exportConversation}>Exporter la discussion <span>↓</span></button>}
        <button type="button" className="newConversation futureActionPrimary" onClick={startNewConversation} disabled={busy} aria-label="Commencer une nouvelle discussion" title={busy?'Attends la fin de la réponse en cours':'Commencer une nouvelle discussion'}>Nouvelle discussion <span>↗</span></button>
      </div>
    </header>

    <div className="conversationFrame futureFrame">
      <div className="conversationTop futureTop">
        <span><i/> BAYE CORE <b>/</b> CANAL DE CONVERSATION</span>
        <small><span className="futureModeTag">{kind.toUpperCase()}</span><span className="futureSessionTag">SESSION ACTIVE</span></small>
      </div>

      <div className="conversationMessages futureMessages" aria-live="polite">
        {messages.length===0&&<div className="conversationWelcome futureWelcome">
          <div className="welcomePulse futureWelcomePulse" aria-hidden="true">∞</div>
          <p className="futureKicker">UN ESPACE · TOUS LES SUJETS</p>
          <h2>La suite commence ici.</h2>
          <p>Pose une question, partage une idée ou confie un défi. Construisons la réflexion, étape par étape.</p>
          <div className="suggestionPrompts futureSuggestions">
            <button type="button" onClick={()=>setDraft('Aide-moi à développer une idée de projet réaliste.')}> <span className="futurePromptIcon">✳</span><span>Développer une idée</span><b>↗</b></button>
            <button type="button" onClick={()=>setDraft('Explique-moi ce sujet simplement, puis approfondis.')}><span className="futurePromptIcon">⌘</span><span>Apprendre quelque chose</span><b>↗</b></button>
            <button type="button" onClick={()=>setDraft('Aide-moi à analyser un problème et trouver des solutions.')}><span className="futurePromptIcon">◇</span><span>Résoudre un problème</span><b>↗</b></button>
          </div>
        </div>}

        {messages.map((message,index)=><article key={index} className={'chatMessage futureMessage '+message.role}>
          <div className="chatAvatar futureAvatar">{message.role==='assistant'?'B':'VOUS'}</div>
          <div className="chatBubble futureBubble">
            <div className="chatRole">{message.role==='assistant'?'BAYE INTELLIGENCE':'VOUS'}</div>
            {message.attachments?.length>0&&<div className="chatMediaPreviews">{message.attachments.map((item,itemIndex)=><div className="chatMediaPreview" key={itemIndex}><img src={item.preview} alt={item.kind==='video'?'Aperçu de la vidéo importée':'Image importée'}/><small>{item.kind==='video'?'VIDÉO · '+item.frames.length+' IMAGES ANALYSÉES':'IMAGE'}</small></div>)}</div>}
            <div className="chatContent">{message.content}</div>
            {message.role==='assistant'&&message.qualityEvaluation&&<div className="chatQuality hint quiet"><small>SCREENING QUALITÉ BAYE · HEURISTIQUE</small><p>Indicateur non factuel, ne certifie pas la véracité.</p>{message.qualityEvaluation.findings?.length>0&&<ul>{message.qualityEvaluation.findings.map((item,i)=><li key={i}>{typeof item==='string'?item:JSON.stringify(item)}</li>)}</ul>}</div>}
            {message.role==='assistant'&&message.handoff&&<div className="globalHandoff"><small>ORIENTATION BAYE GLOBAL · {message.handoff.status.replaceAll('_',' ').toUpperCase()}</small><p>La demande est préparée, mais aucune action du module n’a été lancée.</p><button type="button" onClick={()=>onOpenModule?.(message.handoff)}>{message.handoff.label} ↗</button></div>}
            {message.role==='assistant'&&<div className="chatActions futureChatActions"><button type="button" onClick={()=>readAloud(message.content,index)}>{speakingIndex===index?'■ Arrêter':'◖ Écouter'}</button><button type="button" onClick={()=>{navigator.clipboard?.writeText(message.content).catch(()=>setError('Copie indisponible.'));}}>Copier</button></div>}
          </div>
        </article>)}

        {busy&&<div className="chatThinking futureThinking"><span className="chatAvatar futureAvatar">B</span><div><b>BAYE prépare sa réponse</b><i/><i/><i/></div></div>}
        <div ref={endRef}/>
      </div>

      {error&&<div className="chatError futureError" role="alert">{error}<button type="button" onClick={()=>setError('')}>Fermer</button></div>}

      <div className="voiceSettings conversationSettings futureSettings">
        <div className="futureSettingField"><label htmlFor="bayeConversationMode">MODE DE CONVERSATION</label>
          <select id="bayeConversationMode" value={kind} onChange={event=>onKindChange?.(event.target.value)}>
            <option value="Conversation">Conversation globale</option><option value="Texte">Texte</option><option value="Idée de projet">Idée de projet</option><option value="Plan">Plan</option><option value="Code">Code</option><option value="Message">Message</option>
          </select>
        </div>
        <div className="futureSettingField"><label htmlFor="bayeVoiceLanguage">LANGUE DE LA VOIX</label>
          <select id="bayeVoiceLanguage" value={voiceLanguage} onChange={event=>setVoiceLanguage(event.target.value)}>
            {VOICE_LANGUAGES.map(language=><option key={language.code} value={language.code}>{language.label}</option>)}
          </select>
        </div>
        <label className="autoRead futureAutoRead"><input type="checkbox" checked={autoRead} onChange={event=>setAutoRead(event.target.checked)}/> <span>Lire les réponses automatiquement</span></label>
      </div>

      {attachments.length>0&&<div className="bayeMediaPending futureMediaPending"><div><b>{attachments.length} média(x) prêt(s)</b><small>{attachments.reduce((count,item)=>count+item.frames.length,0)} image(s) seront transmises au moteur visuel configuré.</small></div><div className="bayeMediaPendingItems">{attachments.map((item,index)=><div className="bayeMediaPendingItem" key={index}><img src={item.preview} alt={item.kind==='video'?'Aperçu vidéo':'Aperçu image'}/><span>{item.kind==='video'?'VIDÉO':'IMAGE'}</span><button type="button" onClick={()=>setAttachments(current=>current.filter((_,itemIndex)=>itemIndex!==index))} disabled={busy} aria-label="Retirer le média">×</button></div>)}</div></div>}

      <div className="futureComposerDock">
        <div className="futureComposerLabel"><span>ÉCRIRE À BAYE</span><small>Vos idées commencent par un message.</small></div>
        <div className="composer futureComposer">
          <BayePlusMenu disabled={busy} onCreateImage={()=>onCreateImage?.(draft.trim())} onPickMedia={pickMedia}/>
          <button type="button" className={'voiceButton '+(voiceState==='listening'?'listening':'')} onClick={voiceState==='listening'?stopVoice:startVoice} disabled={busy} aria-label={voiceState==='listening'?'Arrêter le microphone':'Dicter un message'}>{voiceState==='listening'?'■':'🎙'}</button>
          <textarea disabled={busy} value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send();}}} rows={1} placeholder={voiceState==='listening'?'Je vous écoute…':'Écrivez votre message à BAYE…'} aria-label="Message à BAYE"/>
          <button type="button" className="sendButton" onClick={()=>{void send()}} disabled={(!draft.trim()&&!attachments.length)||busy} aria-busy={busy} aria-label={busy?"Envoi en cours":"Envoyer le message"} title={busy?"BAYE traite votre message":"Envoyer le message"}>{busy?"···":"↑"}</button>
        </div>
        <div className="composerFoot futureComposerFoot"><span>{voiceState==='listening'?'MICROPHONE ACTIF · PARLEZ MAINTENANT':'ENTRÉE POUR ENVOYER · MAJ + ENTRÉE POUR UNE LIGNE'}</span><span>VOIX SELON LES FONCTIONS DISPONIBLES SUR L’APPAREIL</span></div>
      </div>
    </div>

    <p className="conversationDisclosure futureDisclosure">{visionStatusKnown?(visionConfigured?'MODULE VISION ACTIF · Les médias visuels peuvent être soumis au moteur BAYE.':'MODULE VISION EN ATTENTE · Les médias peuvent être préparés, mais l’analyse visuelle n’est pas active.'):'STATUT DU MODULE VISION INCONNU · Vérifie sa disponibilité avant d’envoyer un média.'} La saisie et la lecture vocales reposent sur les fonctions prises en charge par le navigateur et l’appareil. Une vidéo est analysée à partir de quatre images maximum ; sa piste audio n’est pas analysée.</p>
  </section>;
}
