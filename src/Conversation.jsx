import React,{useEffect,useRef,useState} from 'react';
import BayePlusMenu from './components/BayePlusMenu.jsx';
import {requestChat} from './chat-request.js';
import {prepareChatMediaFile,combineChatMediaFrames,CHAT_MEDIA_LIMITS} from './chat-media.js';
import {buildConversationHistory} from './conversation-history.js';
import {listAccountConversations,createAccountConversation,getAccountConversation,appendAccountConversation,deleteAccountConversation,hasAccountConversationSession,getAccountConversationSessionToken} from './account-conversations.js';
// Conversation endpoint: POST /api/chat (transport and timeout are centralized in requestChat).

const VOICE_LANGUAGES=[
  {code:'fr-FR',label:'Français'},
  {code:'en-US',label:'English'},
  {code:'wo-SN',label:'Wolof · expérimental'},
  {code:'ff-SN',label:'Pulaar · expérimental'},
  {code:'bm-ML',label:'Bambara · expérimental'},
];

export default function Conversation({api,kind='Conversation',onKindChange,onCreateImage,onOpenModule,visionConfigured=false,visionStatusKnown=false,active=false}){
  const [messages,setMessages]=useState([]);
  const [draft,setDraft]=useState('');
  const [attachments,setAttachments]=useState([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [qualityReview,setQualityReview]=useState(null);
  const [voiceState,setVoiceState]=useState('idle');
  const [speakingIndex,setSpeakingIndex]=useState(-1);
  const [voiceLanguage,setVoiceLanguage]=useState('fr-FR');
  const [autoRead,setAutoRead]=useState(false);
  const [savedConversations,setSavedConversations]=useState([]);
  const [activeConversationId,setActiveConversationId]=useState(null);
  const [historyStatus,setHistoryStatus]=useState('idle');
  const [historyError,setHistoryError]=useState('');
  const [historyHasMore,setHistoryHasMore]=useState(false);
  const [historyNextBefore,setHistoryNextBefore]=useState(null);
  const [historyLoadingOlder,setHistoryLoadingOlder]=useState(false);
  const [historyOperationBusy,setHistoryOperationBusy]=useState(false);
  const [sessionEpoch,setSessionEpoch]=useState(0);
  const recognitionRef=useRef(null);
  const draftBaseRef=useRef('');
  const endRef=useRef(null);
  const sendingRef=useRef(false);
  const historyOperationRef=useRef(false);
  const sessionTokenRef=useRef(getAccountConversationSessionToken());

  function synchronizeSessionNow(){
    const currentToken=getAccountConversationSessionToken();
    if(sessionTokenRef.current===currentToken)return true;
    sessionTokenRef.current=currentToken;
    setMessages([]);setDraft('');setAttachments([]);setSavedConversations([]);
    setActiveConversationId(null);setHistoryHasMore(false);setHistoryNextBefore(null);setError('');setQualityReview(null);setHistoryError('');
    setHistoryStatus(currentToken?'loading':'guest');
    stopVoice();stopSpeaking();
    setSessionEpoch(value=>value+1);
    return false;
  }

  useEffect(()=>{endRef.current?.scrollIntoView({behavior:'auto',block:'end'});},[messages,busy]);

  // sessionStorage has no same-tab storage event; polling closes that gap while the view stays mounted.
  useEffect(()=>{
    const synchronize=()=>{synchronizeSessionNow();};
    const onStorage=event=>{if(!event||event.key==='baye.account.session')synchronize();};
    window.addEventListener('focus',synchronize);
    window.addEventListener('storage',onStorage);
    window.addEventListener('baye:account-session-changed',synchronize);
    const interval=window.setInterval(synchronize,250);
    return()=>{window.clearInterval(interval);window.removeEventListener('focus',synchronize);window.removeEventListener('storage',onStorage);window.removeEventListener('baye:account-session-changed',synchronize);};
  },[]);

  useEffect(()=>{
    if(!active)return undefined;
    let current=true;
    const sessionToken=getAccountConversationSessionToken();
    if(sessionTokenRef.current!==sessionToken){synchronizeSessionNow();return undefined;}
    setHistoryStatus('loading');
    setHistoryError('');
    (async()=>{
      try{
        const result=await listAccountConversations(api,{sessionToken});
        if(!current)return;
        if(getAccountConversationSessionToken()!==sessionToken){
          setMessages([]);setActiveConversationId(null);setSavedConversations([]);
          setHistoryStatus('unavailable');
          setHistoryError('La session a changé. Rouvre Studio ou Chat pour recharger le compte actif.');
          return;
        }
        if(!result.authenticated){
          setSavedConversations([]);
          setActiveConversationId(null);
          setMessages([]);
          setHistoryHasMore(false);setHistoryNextBefore(null);
          setHistoryStatus('guest');
          return;
        }
        setSavedConversations(result.conversations);
        setHistoryStatus('ready');
      }catch(err){
        if(!current)return;
        setHistoryStatus('unavailable');
        setHistoryError(err.message||'Historique indisponible.');
      }
    })();
    return()=>{current=false;};
  },[api,active,sessionEpoch]);

  async function openSavedConversation(id){
    if(busy||sendingRef.current||historyOperationRef.current)return;
    if(!synchronizeSessionNow())return;
    const sessionToken=getAccountConversationSessionToken();
    historyOperationRef.current=true;setHistoryOperationBusy(true);
    setHistoryError('');setHistoryStatus('loading');
    try{
      const conversation=await getAccountConversation(api,id,{sessionToken});
      if(getAccountConversationSessionToken()!==sessionToken)throw Object.assign(new Error('La session du compte a changé.'),{code:'BAYE_SESSION_CHANGED'});
      if(!conversation)throw new Error('Cette conversation n’est plus accessible.');
      setMessages((conversation.messages||[]).map(message=>({role:message.role,content:message.content})));
      setHistoryHasMore(Boolean(conversation.hasMore));
      setHistoryNextBefore(conversation.nextBefore||null);
      setActiveConversationId(conversation.id);
      setDraft('');
      setAttachments([]);
      stopSpeaking();
      setHistoryStatus('ready');
    }catch(err){
      if(getAccountConversationSessionToken()!==sessionToken){setMessages([]);setActiveConversationId(null);setSavedConversations([]);}
      setHistoryStatus('unavailable');
      setHistoryError(err.message||'Impossible de charger cette conversation.');
    }finally{
      historyOperationRef.current=false;setHistoryOperationBusy(false);
    }
  }

  async function loadOlderConversationMessages(){
    if(!activeConversationId||!historyHasMore||!historyNextBefore||busy||sendingRef.current||historyOperationRef.current)return;
    if(!synchronizeSessionNow())return;
    const sessionToken=getAccountConversationSessionToken();
    const conversationId=activeConversationId;
    const cursor=historyNextBefore;
    historyOperationRef.current=true;setHistoryOperationBusy(true);setHistoryLoadingOlder(true);
    try{
      const page=await getAccountConversation(api,conversationId,{sessionToken,limit:16,before:cursor});
      if(getAccountConversationSessionToken()!==sessionToken||sessionTokenRef.current!==sessionToken){
        throw Object.assign(new Error('La session du compte a changé.'),{code:'BAYE_SESSION_CHANGED'});
      }
      if(!page)throw new Error('Cette conversation n’est plus accessible.');
      const older=(page.messages||[]).map(message=>({role:message.role,content:message.content}));
      setMessages(current=>[...older,...current].slice(-500));
      setHistoryHasMore(Boolean(page.hasMore));
      setHistoryNextBefore(page.nextBefore||null);
      setHistoryError('');
    }catch(err){
      if(getAccountConversationSessionToken()!==sessionToken){
        setMessages([]);setActiveConversationId(null);setSavedConversations([]);
        setHistoryHasMore(false);setHistoryNextBefore(null);
      }
      setHistoryError(err.message||'Impossible de charger les messages précédents.');
    }finally{
      historyOperationRef.current=false;setHistoryOperationBusy(false);setHistoryLoadingOlder(false);
    }
  }

  async function removeSavedConversation(id){
    if(!window.confirm('Supprimer définitivement cette conversation enregistrée ?'))return;
    const sessionToken=getAccountConversationSessionToken();
    try{
      const deleted=await deleteAccountConversation(api,id,{sessionToken});
      if(getAccountConversationSessionToken()!==sessionToken)throw Object.assign(new Error('La session du compte a changé.'),{code:'BAYE_SESSION_CHANGED'});
      if(!deleted)throw new Error('La conversation n’a pas pu être supprimée.');
      setSavedConversations(current=>current.filter(item=>item.id!==id));
      if(activeConversationId===id){
        setActiveConversationId(null);
        setMessages([]);setHistoryHasMore(false);setHistoryNextBefore(null);
      }
      setHistoryError('');
    }catch(err){
      if(getAccountConversationSessionToken()!==sessionToken){
        setMessages([]);setActiveConversationId(null);setSavedConversations([]);
        setHistoryStatus('unavailable');
      }
      setHistoryError(err.message||'Suppression impossible.');
    }
  }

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
    if(!synchronizeSessionNow()){
      setError('La session du compte vient de changer. Le transcript a été effacé ; vérifie le compte avant de continuer.');return;
    }
    const sessionTokenAtSend=getAccountConversationSessionToken();
    if((!content&&!attachments.length)||busy||sendingRef.current||historyOperationRef.current)return;
    sendingRef.current=true;
    const selectedAttachments=attachments;
    const previousMessages=messages;
    setBusy(true);
    setError('');
    setQualityReview(null);
    try{
      recognitionRef.current?.stop?.();
      setVoiceState('idle');
      stopSpeaking();
      const mediaFrames=selectedAttachments.flatMap(item=>item.frames);
      const visionImage=mediaFrames.length>1
        ? await combineChatMediaFrames(mediaFrames)
        : (mediaFrames[0]||null);
      const baseMediaPrompt=content||'Analyse les médias joints et décris les éléments observables.';
      const mediaPrompt=mediaFrames.length>1
        ? baseMediaPrompt+'\\n\\nLes visuels sont réunis dans une planche numérotée VISUEL 1, VISUEL 2, etc. Analyse chaque zone et compare-les lorsque cela aide à répondre. Si ces visuels proviennent d’une vidéo, il s’agit seulement d’images extraites ; aucun son n’est fourni.'
        : baseMediaPrompt;
      if(getAccountConversationSessionToken()!==sessionTokenAtSend||sessionTokenRef.current!==sessionTokenAtSend){
        throw Object.assign(new Error('La session du compte a changé pendant la préparation.'),{code:'BAYE_SESSION_CHANGED'});
      }
      const userContent=visionImage
        ? [{type:'text',text:mediaPrompt},{type:'image_url',image_url:{url:visionImage,detail:'low'}}]
        : content;
      const history=buildConversationHistory(messages);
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
      const data=await requestChat(api,next,{kind,accountSessionToken:sessionTokenAtSend});
      if(getAccountConversationSessionToken()!==sessionTokenAtSend||sessionTokenRef.current!==sessionTokenAtSend){
        throw Object.assign(new Error('La session du compte a changé pendant l’envoi.'),{code:'BAYE_SESSION_CHANGED'});
      }
      setMessages(current=>[...current,{role:'assistant',content:data.result,qualityEvaluation:data.qualityEvaluation||null,handoff:data.handoff||null}].slice(-16));
      if(sessionTokenAtSend){
        let conversationId=activeConversationId;
        let createdDuringSave=false;
        try{
          if(!conversationId){
            const created=await createAccountConversation(api,'global',{sessionToken:sessionTokenAtSend});
            if(getAccountConversationSessionToken()!==sessionTokenAtSend)throw Object.assign(new Error('La session du compte a changé pendant l’enregistrement.'),{code:'BAYE_SESSION_CHANGED'});
            if(!created)throw new Error('Session de compte indisponible.');
            conversationId=created.id;
            createdDuringSave=true;
          }
          // Persist only text. Media binaries and previews are deliberately excluded.
          await appendAccountConversation(api,conversationId,[
            {role:'user',content:displayContent},
            {role:'assistant',content:data.result},
          ],{sessionToken:sessionTokenAtSend});
          if(getAccountConversationSessionToken()!==sessionTokenAtSend)throw Object.assign(new Error('La session du compte a changé pendant l’enregistrement.'),{code:'BAYE_SESSION_CHANGED'});
          setActiveConversationId(conversationId);
          setHistoryStatus('ready');
          setHistoryError('');
          createdDuringSave=false;
        }catch(saveError){
          if(createdDuringSave&&conversationId){
            try{await deleteAccountConversation(api,conversationId,{sessionToken:sessionTokenAtSend});}catch{}
          }
          if(getAccountConversationSessionToken()!==sessionTokenAtSend||saveError?.code==='BAYE_SESSION_CHANGED'){
            setMessages([]);setActiveConversationId(null);setDraft('');setAttachments([]);
            setHistoryStatus('unavailable');
            setHistoryError('La session a changé pendant l’opération. Recharge l’historique du compte avant de continuer.');
            setError('La session du compte a changé. Le transcript local a été effacé pour protéger les comptes.');
            return;
          }
          setHistoryStatus('unavailable');
          setHistoryError(saveError.message||'La réponse est reçue, mais son enregistrement a échoué.');
        }
        if(conversationId&&!createdDuringSave){
          try{
            const refreshed=await listAccountConversations(api,{sessionToken:sessionTokenAtSend});
            if(getAccountConversationSessionToken()!==sessionTokenAtSend)throw Object.assign(new Error('La session du compte a changé pendant la synchronisation.'),{code:'BAYE_SESSION_CHANGED'});
            setSavedConversations(refreshed.conversations);
          }catch(refreshError){
            if(getAccountConversationSessionToken()!==sessionTokenAtSend||refreshError?.code==='BAYE_SESSION_CHANGED'){
              setMessages([]);setActiveConversationId(null);setDraft('');setAttachments([]);
              setHistoryStatus('unavailable');
              setHistoryError('La session a changé pendant la synchronisation. Recharge l’historique du compte.');
              setError('La session du compte a changé. Le transcript local a été effacé pour protéger les comptes.');
              return;
            }
            setHistoryStatus('unavailable');
            setHistoryError(refreshError.message||'La conversation est enregistrée, mais la liste ne peut pas être actualisée.');
          }
        }
      }else{
        setHistoryStatus('guest');
        setSavedConversations([]);
        setActiveConversationId(null);
      }
      if(autoRead)speakText(data.result);
    }catch(err){
      if(getAccountConversationSessionToken()!==sessionTokenAtSend||err?.code==='BAYE_SESSION_CHANGED'){
        // Never carry one account's transcript into another account's active session.
        setMessages([]);
        setActiveConversationId(null);
        setDraft('');
        setAttachments([]);
        setHistoryStatus('unavailable');
        setHistoryError('La session a changé pendant l’opération. Recharge l’historique du compte avant de continuer.');
        setError('La session du compte a changé pendant l’envoi. Le transcript local a été effacé pour protéger les comptes.');
      }else{
        // Roll back the optimistic user turn so retrying cannot duplicate it in API history.
        setMessages(previousMessages);
        setDraft(content);
        setAttachments(selectedAttachments);
        const reason=err instanceof TypeError?'Connexion au moteur indisponible. Vérifie ton réseau puis réessaie.':(err.message||'Connexion impossible.');
        if(err?.code==='STUDIO_QUALITY_REVIEW_REQUIRED'&&err?.qualityEvaluation){
          setQualityReview(err.qualityEvaluation);
        }
        setError(reason+' Ton message et ses médias ont été conservés pour réessayer.');
      }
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
    if(busy||sendingRef.current||historyOperationRef.current)return;
    const hasContent=messages.length>0||Boolean(draft.trim())||attachments.length>0;
    if(hasContent&&!window.confirm('Commencer une nouvelle discussion ? Les messages, le brouillon et les médias en attente seront effacés. Exporte d’abord les messages si tu souhaites les conserver.'))return;
    setMessages([]);
    setActiveConversationId(null);
    setHistoryHasMore(false);setHistoryNextBefore(null);
    setHistoryError('');
    setDraft('');
    setAttachments([]);
    setError('');
    stopSpeaking();
    stopVoice();
  }

  return <section className="conversationWorkspace futureConversation infinityExperience">
    <header className="infinityHeader">
      <div className="infinityIdentity">
        <div className="infinityMark" aria-hidden="true">∞</div>
        <div><span>BAYE <b>INFINITY</b></span><small>BY WEMAD · CONVERSATION CORE</small></div>
      </div>
      <div className="infinityHeaderStatus"><i/>{busy?'EN COURS':'ESPACE ACTIF'}</div>
      <button type="button" className="infinityNew" onClick={startNewConversation} disabled={busy||historyOperationBusy} aria-label="Nouvelle discussion" title="Nouvelle discussion">＋</button>
    </header>

    <div className="infinityIntro">
      <div><p className="infinityEyebrow">UN ESPACE. SANS FRONTIÈRES.</p><h1>Que souhaitez-vous <em>explorer ?</em></h1></div>
      {messages.length>0&&<button type="button" className="infinityExport" onClick={exportConversation}>Exporter <span>↗</span></button>}
    </div>

    <div className="infinityStage">
      <div className="infinityStageBar"><span><i/> DIALOGUE EN DIRECT</span><span>{kind.toUpperCase()} <b>·</b> CORE 01</span></div>
      {historyStatus!=='guest'&&<details className="infinityHistory">
        <summary>Historique des conversations <b>{savedConversations.length}</b> <span>{historyStatus==='loading'?'Synchronisation…':historyStatus==='unavailable'?'Indisponible':'Compte connecté'}</span></summary>
        <div className="infinityHistoryList">
          {savedConversations.length===0&&<p>{historyStatus==='loading'?'Chargement de votre historique…':'Aucune conversation enregistrée pour le moment.'}</p>}
          {savedConversations.map(item=><div className="infinityHistoryItem" key={item.id}>
            <button type="button" onClick={()=>openSavedConversation(item.id)} disabled={busy||historyOperationBusy||historyStatus==='loading'}>
              <b>{item.title||'Nouvelle conversation'}</b><small>{item.module.toUpperCase()} · {item.message_count} message(s)</small>
            </button>
            <button type="button" onClick={()=>removeSavedConversation(item.id)} aria-label="Supprimer cette conversation" title="Supprimer cette conversation">×</button>
          </div>)}
          {historyError&&<p role="status">{historyError}</p>}
        </div>
      </details>}
      <div className="infinityTranscript" aria-live="polite">
        {messages.length===0&&<div className="infinityWelcome">
          <div className="infinityWelcomeOrb" aria-hidden="true"><span>∞</span><i/></div>
          <p className="infinityEyebrow">VOTRE ESPACE DE RÉFLEXION</p>
          <h2>Une idée peut tout commencer.</h2>
          <p>Posez votre question. Explorez une piste. Construisons la suite ensemble.</p>
          <div className="infinitySuggestions">
            <button type="button" onClick={()=>setDraft('Aide-moi à développer une idée de projet réaliste.')}><span>✳</span><b>Faire naître une idée</b><i>↗</i></button>
            <button type="button" onClick={()=>setDraft('Explique-moi ce sujet simplement, puis approfondis.')}><span>⌘</span><b>Comprendre en profondeur</b><i>↗</i></button>
            <button type="button" onClick={()=>setDraft('Aide-moi à analyser un problème et trouver des solutions.')}><span>◇</span><b>Résoudre un défi</b><i>↗</i></button>
          </div>
        </div>}

        {historyHasMore&&activeConversationId&&<button type="button" className="infinityLoadOlder" onClick={()=>{void loadOlderConversationMessages()}} disabled={historyLoadingOlder||historyOperationBusy||busy}>{historyLoadingOlder?'Chargement…':'Afficher les messages précédents'}</button>}
        {messages.map((message,index)=><article key={index} className={'infinityMessage '+message.role}>
          <div className="infinityMessageMark">{message.role==='assistant'?'∞':'VOUS'}</div>
          <div className="infinityMessageBody">
            <div className="infinityMessageMeta"><b>{message.role==='assistant'?'BAYE':'VOUS'}</b><span>{message.role==='assistant'?'INTELLIGENCE':'MESSAGE'}</span></div>
            {message.attachments?.length>0&&<div className="chatMediaPreviews">{message.attachments.map((item,itemIndex)=><div className="chatMediaPreview" key={itemIndex}><img src={item.preview} alt={item.kind==='video'?'Aperçu de la vidéo importée':'Image importée'}/><small>{item.kind==='video'?'VIDÉO · '+item.frames.length+' IMAGES':'IMAGE'}</small></div>)}</div>}
            <div className="infinityMessageText">{message.content}</div>
            {message.role==='assistant'&&message.qualityEvaluation&&<div className="chatQuality hint quiet"><small>INDICATEUR QUALITÉ BAYE · HEURISTIQUE</small><p>Ne certifie pas la véracité du contenu.</p>{message.qualityEvaluation.findings?.length>0&&<ul>{message.qualityEvaluation.findings.map((item,i)=><li key={i}>{typeof item==='string'?item:JSON.stringify(item)}</li>)}</ul>}</div>}
            {message.role==='assistant'&&message.handoff&&<div className="globalHandoff"><small>ORIENTATION BAYE GLOBAL · {message.handoff.status.replaceAll('_',' ').toUpperCase()}</small><p>La demande est préparée, mais aucune action du module n’a été lancée.</p><button type="button" onClick={()=>onOpenModule?.(message.handoff)}>{message.handoff.label} ↗</button></div>}
            {message.role==='assistant'&&<div className="infinityMessageActions"><button type="button" onClick={()=>readAloud(message.content,index)}>{speakingIndex===index?'Arrêter la lecture':'Écouter'}</button><button type="button" onClick={()=>{navigator.clipboard?.writeText(message.content).catch(()=>setError('Copie indisponible.'));}}>Copier</button></div>}
          </div>
        </article>)}

        {busy&&<div className="infinityThinking"><span>∞</span><div><b>BAYE construit sa réponse</b><small>Analyse en cours</small></div><i/><i/><i/></div>}
        <div ref={endRef}/>
      </div>

      {error&&<div className="infinityError" role="alert"><span>!</span><div><b>{qualityReview?'Réponse retenue pour révision':'Envoi non abouti'}</b><p>{error}</p>{qualityReview&&<div className="chatQuality hint quiet"><small>CONTRÔLES HEURISTIQUES · PAS UNE PREUVE DE VÉRITÉ</small>{qualityReview.findings?.length>0?<ul>{qualityReview.findings.map((item,i)=><li key={i}>{item.label||item.id||'Signal détecté'}{item.excerpt?': '+item.excerpt:''}</li>)}</ul>:<p>Le contrôle de publication n’a pas pu confirmer toutes les conditions requises.</p>}<p>Révise le contenu et reformule la demande avant de réessayer.</p></div>}</div><button type="button" onClick={()=>{setError('');setQualityReview(null)}} aria-label="Fermer le message">×</button></div>}

      {attachments.length>0&&<div className="infinityPending"><div><b>{attachments.length} média(x) ajouté(s)</b><small>{attachments.reduce((count,item)=>count+item.frames.length,0)} image(s) préparées pour l’envoi.</small></div><div className="bayeMediaPendingItems">{attachments.map((item,index)=><div className="bayeMediaPendingItem" key={index}><img src={item.preview} alt={item.kind==='video'?'Aperçu vidéo':'Aperçu image'}/><span>{item.kind==='video'?'VIDÉO':'IMAGE'}</span><button type="button" onClick={()=>setAttachments(current=>current.filter((_,itemIndex)=>itemIndex!==index))} disabled={busy} aria-label="Retirer le média">×</button></div>)}</div></div>}

      {historyStatus==='unavailable'&&historyError&&<div className="infinityHistoryNotice" role="status">La réponse de BAYE reste disponible, mais l’historique du compte n’a pas pu être synchronisé : {historyError}</div>}

      <div className="infinityComposer">
        <div className="infinityComposerTop"><span>MESSAGE À BAYE</span><small>{voiceState==='listening'?'MICRO ACTIF · PARLEZ':'ESPACE PRIVÉ DE SAISIE'}</small></div>
        <div className="infinityInput">
          <BayePlusMenu disabled={busy||historyOperationBusy} onCreateImage={()=>onCreateImage?.(draft.trim())} onPickMedia={pickMedia}/>
          <button type="button" className={'voiceButton '+(voiceState==='listening'?'listening':'')} onClick={voiceState==='listening'?stopVoice:startVoice} disabled={busy||historyOperationBusy} aria-label={voiceState==='listening'?'Arrêter le microphone':'Dicter un message'}>◖</button>
          <textarea disabled={busy||historyOperationBusy} value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();send();}}} rows={1} placeholder={voiceState==='listening'?'Je vous écoute…':'Écrivez votre message…'} aria-label="Message à BAYE"/>
          <button type="button" className="sendButton" onClick={()=>{void send()}} disabled={(!draft.trim()&&!attachments.length)||busy||historyOperationBusy} aria-busy={busy||historyOperationBusy} aria-label={busy?'Envoi en cours':'Envoyer le message'} title={busy?'BAYE traite votre message':'Envoyer le message'}>{busy?'···':'↑'}</button>
        </div>
        <div className="infinityComposerFoot"><span>ENTRÉE POUR ENVOYER</span><span>MAJ + ENTRÉE POUR UNE LIGNE</span></div>
      </div>

      <details className="infinityPreferences">
        <summary><span>Préférences de conversation</span><b>＋</b></summary>
        <div className="infinityPreferenceGrid">
          <label htmlFor="bayeConversationMode">MODE<select id="bayeConversationMode" value={kind} onChange={event=>onKindChange?.(event.target.value)}><option value="Conversation">Conversation globale</option><option value="Texte">Texte</option><option value="Idée de projet">Idée de projet</option><option value="Plan">Plan</option><option value="Code">Code</option><option value="Message">Message</option></select></label>
          <label htmlFor="bayeVoiceLanguage">LANGUE DE LA VOIX<select id="bayeVoiceLanguage" value={voiceLanguage} onChange={event=>setVoiceLanguage(event.target.value)}>{VOICE_LANGUAGES.map(language=><option key={language.code} value={language.code}>{language.label}</option>)}</select></label>
          <label className="infinityAutoRead"><input type="checkbox" checked={autoRead} onChange={event=>setAutoRead(event.target.checked)}/> Lire les réponses automatiquement</label>
        </div>
      </details>
    </div>
    <p className="infinityDisclosure">{visionStatusKnown?(visionConfigured?'CONFIGURATION VISION PRÉSENTE · Le moteur confirme chaque analyse au moment de l’envoi.':'MODULE VISION EN ATTENTE · Les médias peuvent être préparés, mais l’analyse visuelle n’est pas active.'):'STATUT DU MODULE VISION INCONNU · Vérifie sa disponibilité avant d’envoyer un média.'} La saisie et la lecture vocales dépendent des fonctions du navigateur et de l’appareil. Les médias joints ne sont pas conservés dans l’historique durable. Les vidéos sont analysées à partir d’images extraites ; leur piste audio n’est pas analysée.</p>
  </section>;
}
