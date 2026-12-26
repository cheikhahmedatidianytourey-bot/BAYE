import { readJsonLimited } from './bounded-json.js';
export const CLOUDFLARE_VISION_MODEL='@cf/meta/llama-3.2-11b-vision-instruct';
const MAX_IMAGES=5,MAX_IMAGE_CHARS=1_400_000,MAX_TOTAL_CHARS=6_500_000;
const IMAGE_URL=/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export class VisionProviderError extends Error{
  constructor(code,message,status=503){super(message);this.name='VisionProviderError';this.code=code;this.status=status;this.publicMessage=message;}
}
function validateMessages(messages){
  if(!Array.isArray(messages)||messages.length<1||messages.length>100)throw new VisionProviderError('VISION_INVALID_REQUEST','Le contenu envoyé au moteur Vision est invalide.',400);
  let count=0,total=0;
  for(const message of messages){
    if(!message||!['system','user','assistant'].includes(message.role))throw new VisionProviderError('VISION_INVALID_REQUEST','Le contenu envoyé au moteur Vision est invalide.',400);
    if(typeof message.content==='string'){if(message.content.length>100000)throw new VisionProviderError('VISION_INVALID_REQUEST','Le message dépasse la limite autorisée.',400);continue;}
    if(!Array.isArray(message.content)||message.content.length<1||message.content.length>6)throw new VisionProviderError('VISION_INVALID_REQUEST','Le contenu multimodal est invalide.',400);
    for(const part of message.content){
      if(part?.type==='text'&&typeof part.text==='string'&&part.text.length<=6000)continue;
      const imageUrl=part?.type==='image_url'?part.image_url?.url:null;
      if(typeof imageUrl!=='string'||!IMAGE_URL.test(imageUrl)||imageUrl.length>MAX_IMAGE_CHARS)throw new VisionProviderError('VISION_INVALID_IMAGE','Une image est invalide ou dépasse la limite autorisée.',400);
      count++;total+=imageUrl.length;
      if(count>MAX_IMAGES||total>MAX_TOTAL_CHARS)throw new VisionProviderError('VISION_IMAGE_LIMIT','Le nombre ou la taille totale des images dépasse la limite autorisée.',413);
    }
  }
  if(count<1)throw new VisionProviderError('VISION_IMAGE_REQUIRED','Aucune image valide n’a été reçue.',400);
}
export async function analyzeCloudflareVision({messages,env=process.env,fetchImpl=fetch}){
  const enabled=env.AI_VISION_ENABLED==='true'&&env.AI_VISION_META_LICENSE_ACCEPTED==='true'&&env.AI_VISION_FREE_TIER_CONFIRMED==='true'&&Boolean(env.CLOUDFLARE_ACCOUNT_ID&&env.CLOUDFLARE_API_TOKEN)&&(!env.AI_VISION_MODEL||env.AI_VISION_MODEL===CLOUDFLARE_VISION_MODEL);
  if(!enabled)throw new VisionProviderError('VISION_NOT_CONFIGURED','Le module Vision n’est pas encore activé ou autorisé dans BAYE.',503);
  validateMessages(messages);
  const accountId=String(env.CLOUDFLARE_ACCOUNT_ID),token=String(env.CLOUDFLARE_API_TOKEN);
  const url='https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(accountId)+'/ai/run/'+CLOUDFLARE_VISION_MODEL;
  let response;
  try{response=await fetchImpl(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({messages,max_tokens:2048,temperature:0.3}),signal:AbortSignal.timeout(90000)});}
  catch(_error){throw new VisionProviderError('VISION_PROVIDER_UNAVAILABLE','Le moteur Vision est temporairement inaccessible. Aucun autre fournisseur ne sera appelé.',503);}
  if(!response.ok){
    let providerError=null;
    try{providerError=await readJsonLimited(response,64*1024);}catch(_error){
      try{await response.body?.cancel?.();}catch{}
    }
    const providerErrors=Array.isArray(providerError?.errors)?providerError.errors:[];
    const codes=providerErrors.map(item=>Number(item?.code)).filter(Number.isSafeInteger);
    const hasCode=code=>codes.includes(code);
    if(response.status===429&&hasCode(3036)){
      throw new VisionProviderError('VISION_QUOTA_EXHAUSTED','Le quota gratuit Workers AI est épuisé. BAYE arrête la demande sans basculer vers un service payant.',429);
    }
    if(response.status===429&&hasCode(3040)){
      throw new VisionProviderError('VISION_CAPACITY_BUSY','Cloudflare manque temporairement de capacité. Réessaie plus tard ; aucun fournisseur payant ne sera appelé.',503);
    }
    if(response.status===429){
      throw new VisionProviderError('VISION_RATE_LIMITED','Cloudflare limite temporairement les demandes Vision. Réessaie plus tard.',429);
    }
    if(response.status===403&&hasCode(5016)){
      throw new VisionProviderError('VISION_LICENSE_REQUIRED','L’accord Meta pour Llama 3.2 Vision n’a pas été enregistré sur ce compte Cloudflare. Le propriétaire doit l’accepter explicitement dans Cloudflare avant toute utilisation.',503);
    }
    if(response.status===403&&hasCode(5035)){
      throw new VisionProviderError('VISION_PAID_PLAN_REQUIRED','Cloudflare indique que ce modèle exige un plan payant. BAYE ne l’activera pas et ne changera pas de plan.',503);
    }
    if(response.status===401||response.status===403){
      throw new VisionProviderError('VISION_ACCESS_REJECTED','Cloudflare a refusé l’accès au moteur Vision. Vérifie les autorisations du jeton et du compte.',503);
    }
    if(response.status===400||response.status===413){
      throw new VisionProviderError('VISION_REQUEST_REJECTED','Cloudflare a rejeté le format ou la taille de la requête Vision.',502);
    }
    throw new VisionProviderError('VISION_PROVIDER_REJECTED','Le moteur Vision a refusé la demande. Aucun fournisseur de remplacement ne sera appelé.',502);
  }
  let data;try{data=await readJsonLimited(response,2*1024*1024);}catch(_error){throw new VisionProviderError('VISION_INVALID_RESPONSE','Le moteur Vision a retourné une réponse invalide.',502);}
  const result=data?.result?.response??data?.result?.result??data?.result;
  const piece=typeof result==='string'?result:'';
  if(data?.success!==true||!piece.trim())throw new VisionProviderError('VISION_EMPTY_RESPONSE','Le moteur Vision n’a retourné aucune analyse exploitable.',502);
  return {piece,providerId:'cloudflare-workers-ai',model:CLOUDFLARE_VISION_MODEL};
}
