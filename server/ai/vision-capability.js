import { CLOUDFLARE_VISION_MODEL } from './vision-adapter.js';
export function getVisionCapabilityStatus(env=process.env){
  const explicitlyEnabled=env.AI_VISION_ENABLED==='true';
  const licenseAccepted=env.AI_VISION_META_LICENSE_ACCEPTED==='true';
  const freeTierConfirmed=env.AI_VISION_FREE_TIER_CONFIRMED==='true';
  const providerConfigured=Boolean(env.CLOUDFLARE_ACCOUNT_ID&&env.CLOUDFLARE_API_TOKEN);
  const modelAllowed=!env.AI_VISION_MODEL||env.AI_VISION_MODEL===CLOUDFLARE_VISION_MODEL;
  const configured=explicitlyEnabled&&licenseAccepted&&freeTierConfirmed&&providerConfigured&&modelAllowed;
  return {configured,status:configured?'provider-dependent':'not-configured',provider:configured?'cloudflare-workers-ai':null,model:configured?CLOUDFLARE_VISION_MODEL:null,imageAnalysis:configured,sampledVideoAnalysis:configured,fullVideoUnderstanding:false,audioTrackAnalysis:false,requiresExplicitOptIn:true,requiresMetaLicenseAcceptance:true,requiresFreeTierConfirmation:true,noPaidFallback:true,acceptedImageFormats:['image/jpeg','image/png','image/webp'],note:configured?'Vision uses the explicitly configured Cloudflare model; quota, account plan and provider availability still apply.':'Vision stays disabled until explicit activation, Meta license acceptance and Cloudflare credentials are all verified.'};
}
