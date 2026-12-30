import { publicPlanCatalog, consumeFreeQuota, refundFreeQuota, quotaUsage, SUBSCRIPTION_PLANS } from './subscription-policy.js';
import { createAccountQuotaStore } from './account-quota-store.js';
import { createAccountConversationStore } from './account-conversation-store.js';
import { createAccountConversationRouter } from './account-conversation-router.js';
import { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } from '@simplewebauthn/server';
import { createOwnerWebAuthnStore, createOwnerSessionAuthenticator } from './owner-webauthn-store.js';
import { createOwnerAuthenticator } from './owner-middleware.js';
import { createPostgresOwnerRateLimiter } from './owner-rate-limit-store.js';
import { verifyOwnerEnrollmentToken } from './owner-enrollment.js';
import { createOwnerAdminStore, createOwnerAdminAuthenticator } from './owner-admin-store.js';
import { Pool } from 'pg';
import express from 'express';
import crypto from 'node:crypto';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { buildBayeCorePrompt, getCoreInfo } from './baye-core.js';
import { buildMissionPlan, getIndependentCoreStatus } from './independent-core.js';
import { runOwnedRuntime } from './owned-runtime.js';
import { executeSafeTool, getSafeToolCatalog } from './tool-execution.js';
import { runSafeWorkflow, getWorkflowLimits } from './safe-workflow.js';
import { MemoryEngine } from './memory-engine.js';
import { runMonitor, startPeriodicMonitor, getMonitorStatus, getMonitorHistory } from './baye-monitor.js';
import { createAcademyRouter } from './academy/router.js';
import { buildDomainSystemPrompt, getBayeCapabilityCatalog } from './ai/domain-router.js';
import { requestAICompletion, getAIProviderStatus, AIProviderError, getAIProviderErrorResponse } from './ai/provider-adapter.js';
import { runGiguk } from './giguk-adapter.js';
import { generateCloudflareImage, getMediaProviderStatus } from './ai/media-adapter.js';
import { verifyTextOutput } from './verification-layer.js';
import { validatePublicImageUrl } from './ai/image-url-validation.js';
import { readJsonLimited } from './ai/bounded-json.js';
import { buildOperationalAudit } from './operational-audit.js';
import { buildStudioInstruction } from './studio-engine.js';
import { getBayeFactualContext } from './baye-factual-context.js';
import { evaluateStudioResponse } from './studio-quality-evaluation.js';
import { validateAppBuilderPrompt, parseGeneratedProject, buildAppBuilderInstruction } from './app-builder.js';
import { inspectBuildTestRequest } from './project-build-test-api.js';
import { runProjectBuildTest } from './project-build-test-runner.js';
import { createConfiguredRenderSandboxAdapter } from './render-sandbox-adapter.js';
import { validateChatMessages } from './chat-contract.js';
import { resolveChatQuotaType } from './chat-quota-type.js';
import { getVisionCapabilityStatus } from './ai/vision-capability.js';
import { analyzeCloudflareVision, VisionProviderError } from './ai/vision-adapter.js';
import { getGlobalCapabilityCatalog, resolveGlobalCapability } from './global-capability-router.js';
import { resolveLocalChat, buildProviderUnavailableReply } from './local-chat-engine.js';
import { inspectComputeResources, planComputeDispatch, getComputeWorkerStatus } from './ai/compute-worker-planner.js';
import { createDurableControlledTaskQueue } from './ai/durable-controlled-task-queue.js';
import { inspectExecutionGate, getExecutionGateStatus } from './ai/controlled-execution-gate.js';
import { buildReleaseReadinessReport } from './ai/release-readiness.js';
import { validateManualTestEvidence } from './ai/manual-test-evidence.js';
import { createParallelComputeSchedulerRouter } from './ai/parallel-compute-scheduler-api.js';
import { validateQuantumCircuit } from './quantum/circuit-contract.js';
import { getQuantumRuntimeStatus } from './quantum/runtime-status.js';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
// Baseline security headers for API responses.
app.use((req,res,next)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','camera=(), microphone=(self), geolocation=()');
  next();
});
app.use((req,res,next)=>express.json({limit:req.path==='/api/chat'?'8mb':req.path.startsWith('/api/conversations')?'256kb':'20kb'})(req,res,next));
const allowedOrigin = process.env.BAYE_ORIGIN || 'https://baye-app.onrender.com';
app.use(cors({origin: allowedOrigin, methods:['POST','GET','DELETE'], allowedHeaders:['Content-Type','Authorization']}));
app.use('/api/', (req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
const configuredApiRateLimit = Number(process.env.BAYE_API_RATE_LIMIT_MAX);
const apiRateLimitMax = Number.isSafeInteger(configuredApiRateLimit)
  && configuredApiRateLimit >= 30
  && configuredApiRateLimit <= 300
  ? configuredApiRateLimit
  : 30;
app.use('/api/', rateLimit({windowMs:60_000, max:apiRateLimitMax, standardHeaders:true, legacyHeaders:false}));
const generationLimiter=rateLimit({windowMs:60_000,max:8,standardHeaders:true,legacyHeaders:false,message:{error:'Trop de demandes de génération. Réessaie dans une minute.'}});
const mediaLimiter=rateLimit({windowMs:60_000,max:5,standardHeaders:true,legacyHeaders:false,message:{error:'Trop de demandes média. Réessaie dans une minute.'}});
const mediaStatusLimiter=rateLimit({windowMs:60_000,max:30,standardHeaders:true,legacyHeaders:false,message:{error:'Trop de vérifications média. Réessaie dans une minute.'}});
app.use('/api/parallel-compute', createParallelComputeSchedulerRouter());
function requireTaskQueueToken(req,res,next){const token=process.env.BAYE_TASK_QUEUE_TOKEN;if(typeof token!=='string'||token.length<32)return res.status(503).json({error:'Task queue API is disabled until a secure access token is configured.'});if(!secureBearerMatch(req,token))return res.status(401).json({error:'Unauthorized'});next();}
app.get('/', (_req,res)=>res.type('text').send('BAYE AI CORE — Gateway online. Use /health for system status.'));
app.get('/health', (_req,res)=>res.json({status:'ok',service:'BAYE AI gateway',core:getCoreInfo(),independentCore:getIndependentCoreStatus()}));
app.get('/api/quantum/status',(_req,res)=>res.json({...getQuantumRuntimeStatus(),circuitValidationAvailable:true}));
app.post('/api/quantum/circuits/validate',generationLimiter,(req,res)=>{const result=validateQuantumCircuit(req.body);if(!result.valid)return res.status(422).json(result);res.json({...result,executionPerformed:false,providerSubmissionPerformed:false});});
app.get('/api/compute-worker/status',requireTaskQueueToken,(_req,res)=>res.json(getComputeWorkerStatus()));
app.post('/api/compute-worker/resources/inspect',requireTaskQueueToken,(req,res)=>{const result=inspectComputeResources(req.body);if(result.status==='rejected')return res.status(400).json(result);res.json(result);});
app.post('/api/compute-worker/dispatch/plan',requireTaskQueueToken,(req,res)=>{const result=planComputeDispatch(req.body);if(result.status==='rejected')return res.status(400).json(result);res.json(result);});
let durableTaskQueue = null;
function requireDurableTaskQueue(_req,res,next){if(!durableTaskQueue)return res.status(503).json({error:'La file durable BAYE nécessite PostgreSQL, la migration 031 et un secret HMAC de 32 octets minimum.'});return next();}
app.get('/api/controlled-task-queue/status',requireTaskQueueToken,requireDurableTaskQueue,async(_req,res)=>{try{res.json(await durableTaskQueue.status());}catch(err){console.error('BAYE durable task queue status failed',err?.message||err);res.status(503).json({error:'File durable momentanément indisponible.'});}});
app.post('/api/controlled-task-queue/tasks',requireTaskQueueToken,requireDurableTaskQueue,generationLimiter,async(req,res)=>{try{const result=await durableTaskQueue.enqueue(req.body);if(result.status==='rejected')return res.status(400).json(result);if(result.status==='conflict')return res.status(409).json(result);res.status(201).json(result);}catch(err){console.error('BAYE durable task enqueue failed',err?.message||err);res.status(503).json({error:'Enregistrement durable indisponible.'});}});
app.get('/api/controlled-task-queue/tasks',requireTaskQueueToken,requireDurableTaskQueue,generationLimiter,async(_req,res)=>{try{res.json({items:await durableTaskQueue.list()});}catch(err){console.error('BAYE durable task list failed',err?.message||err);res.status(503).json({error:'Lecture durable indisponible.'});}});
app.get('/api/controlled-task-queue/tasks/:id',requireTaskQueueToken,requireDurableTaskQueue,generationLimiter,async(req,res)=>{try{const task=await durableTaskQueue.get(req.params.id);if(!task)return res.status(404).json({error:'Task not found.'});res.json({task});}catch(err){console.error('BAYE durable task read failed',err?.message||err);res.status(503).json({error:'Lecture durable indisponible.'});}});
app.post('/api/controlled-task-queue/tasks/:id/stage',requireTaskQueueToken,requireDurableTaskQueue,generationLimiter,async(req,res)=>{try{const result=await durableTaskQueue.transition({...req.body,id:req.params.id});if(result.status==='not-found')return res.status(404).json(result);if(result.status==='rejected')return res.status(400).json(result);if(result.status==='conflict')return res.status(409).json(result);if(result.status==='capacity')return res.status(503).json(result);if(result.status==='blocked')return res.status(422).json(result);res.json(result);}catch(err){console.error('BAYE durable task transition failed',err?.message||err);res.status(503).json({error:'Transition durable indisponible.'});}});
app.get('/api/execution-gate/status',requireTaskQueueToken,(_req,res)=>res.json(getExecutionGateStatus()));
app.post('/api/execution-gate/inspect',requireTaskQueueToken,(req,res)=>{const result=inspectExecutionGate(req.body);if(result.status==='rejected')return res.status(400).json(result);if(result.status==='blocked')return res.status(422).json(result);res.json(result);});
app.get('/api/release-readiness',requireTaskQueueToken,(_req,res)=>res.json(buildReleaseReadinessReport({core:getCoreInfo(),independentCore:getIndependentCoreStatus(),provider:getAIProviderStatus(),media:getMediaProviderStatus(),monitor:getMonitorStatus(),workflow:getWorkflowLimits(),tools:getSafeToolCatalog(),executionGate:getExecutionGateStatus()})));
app.post('/api/manual-test-evidence/validate',requireTaskQueueToken,(req,res)=>{const result=validateManualTestEvidence(req.body);const response={...result,stored:false,certified:false,releaseReady:false,scope:'validation only; evidence is not stored and does not certify the feature'};if(!result.valid)return res.status(400).json(response);res.json(response);});
app.get('/api/operational-audit',(req,res)=>{const secret=process.env.BAYE_MONITOR_SECRET;if(typeof secret!=='string'||secret.length<32)return res.status(503).json({error:'Audit access secret is not securely configured'});if(!secureBearerMatch(req,secret))return res.status(401).json({error:'Unauthorized'});res.json(buildOperationalAudit());});
app.get('/api/independent-core/status',requireTaskQueueToken,(_req,res)=>res.json(getIndependentCoreStatus()));
app.post('/api/independent-core/runtime',requireTaskQueueToken,generationLimiter,(req,res)=>{try{res.json(runOwnedRuntime(req.body?.input));}catch(err){res.status(400).json({error:err.message||'Entrée invalide.'});}});
app.get('/api/independent-core/tools',requireTaskQueueToken,(_req,res)=>res.json({tools:getSafeToolCatalog(),scope:'allowlisted deterministic local tools; no external side effects'}));
app.post('/api/independent-core/tools/execute',requireTaskQueueToken,generationLimiter,(req,res)=>{try{const tool=req.body?.tool;if(typeof tool!=='string')return res.status(400).json({error:'Outil requis.'});const result=executeSafeTool(tool,req.body?.input||{});res.json({result,verification:{passed:true,scope:'deterministic tool checks'}});}catch(err){res.status(400).json({error:err.message||'Entrée invalide.'});}});
app.get('/api/independent-core/workflow-limits',requireTaskQueueToken,(_req,res)=>res.json(getWorkflowLimits()));
app.post('/api/independent-core/workflow',requireTaskQueueToken,generationLimiter,(req,res)=>{try{res.json(runSafeWorkflow(req.body?.steps));}catch(err){res.status(400).json({error:err.message||'Workflow invalide.'});}});
app.post('/api/independent-core/plan',requireTaskQueueToken,generationLimiter,(req,res)=>{try{const mission=req.body?.mission;if(typeof mission!=='string'||mission.trim().length===0)return res.status(400).json({error:'Mission requise.'});if(mission.length>4000)return res.status(400).json({error:'Mission trop longue (maximum 4 000 caractères).'});res.json(buildMissionPlan(mission));}catch(_err){res.status(400).json({error:'Mission invalide.'});}})

function secureBearerMatch(req,secret){
  if(typeof secret!=='string'||secret.length<32)return false;
  const supplied=req.get('authorization')||'';
  const expected='Bearer '+secret;
  return supplied.length===expected.length&&crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected));
}

// BAYE OWNER: raw owner secret is a bootstrap factor only. Dashboard routes require a passkey session.
const ownerId = process.env.BAYE_OWNER_ID?.trim() || '';
const ownerEnrollmentTokenHash = process.env.BAYE_OWNER_ENROLLMENT_TOKEN_SHA256 || '';
const authenticateBayeOwner = createOwnerAuthenticator({
  ownerTokenHash: process.env.BAYE_OWNER_TOKEN_SHA256,
  ownerId
});
const ownerWebAuthnOriginInput = process.env.BAYE_WEBAUTHN_ORIGIN || process.env.BAYE_ORIGIN || 'https://baye-app.onrender.com';
let ownerWebAuthnOrigin = null;
let ownerWebAuthnRpId = process.env.BAYE_WEBAUTHN_RP_ID;
try {
  const configuredOrigin = new URL(ownerWebAuthnOriginInput);
  if ((configuredOrigin.protocol !== 'https:' && configuredOrigin.hostname !== 'localhost')
      || configuredOrigin.pathname !== '/' || configuredOrigin.search || configuredOrigin.hash) {
    throw new Error('A clean HTTPS origin is required for WebAuthn.');
  }
  ownerWebAuthnOrigin = configuredOrigin.origin;
  ownerWebAuthnRpId = ownerWebAuthnRpId || configuredOrigin.hostname;
  if (configuredOrigin.hostname !== ownerWebAuthnRpId) {
    throw new Error('WebAuthn RP ID must exactly match the configured origin host.');
  }
} catch {
  console.error('BAYE OWNER WebAuthn disabled: invalid origin or RP ID configuration.');
  ownerWebAuthnOrigin = null;
  ownerWebAuthnRpId = null;
}
const ownerWebAuthnPool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000 })
  : null;
const ownerWebAuthnStore = ownerWebAuthnPool && ownerWebAuthnOrigin && ownerWebAuthnRpId && ownerId
  ? createOwnerWebAuthnStore({ pool: ownerWebAuthnPool, ownerId })
  : null;
const authenticateBayeOwnerSession = ownerWebAuthnStore
  ? createOwnerSessionAuthenticator({ store: ownerWebAuthnStore })
  : (_req,res) => res.status(503).json({ error: 'La sécurité OWNER WebAuthn nécessite PostgreSQL et une origine HTTPS configurée.' });
const ownerWebAuthnLimiter = createPostgresOwnerRateLimiter({
  pool: ownerWebAuthnPool,
  windowMs: 5 * 60_000,
  max: 8
});

app.get('/api/owner/access', ownerWebAuthnLimiter, authenticateBayeOwner, async (_req,res) => {
  if (!ownerWebAuthnStore) return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
  try {
    const status = await ownerWebAuthnStore.getStatus();
    res.setHeader('Cache-Control','no-store');
    return res.json({ authenticated: true, passkeyEnrolled: status.enrolled });
  } catch {
    return res.status(503).json({ error: 'État de sécurité OWNER indisponible.' });
  }
});

app.post('/api/owner/webauthn/register/options', ownerWebAuthnLimiter, authenticateBayeOwner, async (req,res) => {
  if (!ownerWebAuthnStore || !ownerWebAuthnRpId) return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
  if (!/^[a-f0-9]{64}$/i.test(ownerEnrollmentTokenHash)) return res.status(503).json({ error: 'Autorisation initiale de passkey non configurée.' });
  if (!verifyOwnerEnrollmentToken(req.body?.enrollmentToken, ownerEnrollmentTokenHash)) {
    return res.status(401).json({ error: 'Autorisation initiale de passkey invalide.' });
  }
  try {
    if ((await ownerWebAuthnStore.getStatus()).enrolled) return res.status(409).json({ error: 'Une passkey OWNER est déjà enregistrée.' });
    if (!(await ownerWebAuthnStore.consumeEnrollmentAuthorization())) {
      return res.status(409).json({ error: 'L’autorisation initiale de passkey a déjà été utilisée.' });
    }
    const options = await generateRegistrationOptions({
      rpName: 'BAYE OWNER',
      rpID: ownerWebAuthnRpId,
      userID: Buffer.from(ownerId, 'utf8'),
      userName: ownerId,
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'discouraged',
        userVerification: 'required'
      },
      timeout: 60_000
    });
    await ownerWebAuthnStore.saveChallenge('registration', options.challenge);
    res.setHeader('Cache-Control','no-store');
    return res.json({ options, challenge: options.challenge });
  } catch {
    return res.status(503).json({ error: 'Préparation de l’enregistrement passkey impossible.' });
  }
});

app.post('/api/owner/webauthn/register/verify', ownerWebAuthnLimiter, authenticateBayeOwner, async (req,res) => {
  if (!ownerWebAuthnStore || !ownerWebAuthnRpId) return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
  try {
    const { response, challenge } = req.body || {};
    if (!response || typeof challenge !== 'string' || !(await ownerWebAuthnStore.consumeChallenge('registration', challenge))) {
      return res.status(400).json({ error: 'Challenge passkey absent, expiré ou déjà utilisé.' });
    }
    const verification = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: ownerWebAuthnOrigin,
      expectedRPID: ownerWebAuthnRpId,
      requireUserVerification: true
    });
    if (!verification.verified || !verification.registrationInfo || !verification.registrationInfo.userVerified) {
      return res.status(401).json({ error: 'Vérification locale de la passkey refusée.' });
    }
    const info = verification.registrationInfo;
    const credential = info.credential;
    const saved = await ownerWebAuthnStore.saveCredential(
      { id: credential.id, publicKey: Buffer.from(credential.publicKey), counter: credential.counter, transports: credential.transports || [] },
      info.credentialDeviceType,
      info.credentialBackedUp
    );
    if (!saved) return res.status(409).json({ error: 'Une passkey OWNER existe déjà. Aucun remplacement automatique n’est autorisé.' });
    const session = await ownerWebAuthnStore.createSession();
    res.setHeader('Cache-Control','no-store');
    return res.status(201).json({ authenticated: true, sessionToken: session.token, expiresIn: session.expiresIn });
  } catch {
    return res.status(401).json({ error: 'Enregistrement passkey non validé. Recommencez une cérémonie.' });
  }
});

app.post('/api/owner/webauthn/auth/options', ownerWebAuthnLimiter, authenticateBayeOwner, async (_req,res) => {
  if (!ownerWebAuthnStore || !ownerWebAuthnRpId) return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
  try {
    const credentials = await ownerWebAuthnStore.listActiveCredentials();
    if (!credentials.length) return res.status(409).json({ error: 'Aucune passkey OWNER enregistrée.' });
    const options = await generateAuthenticationOptions({
      rpID: ownerWebAuthnRpId,
      allowCredentials: credentials.map(credential => ({
        id: credential.id,
        transports: credential.transports
      })),
      userVerification: 'required',
      timeout: 60_000
    });
    await ownerWebAuthnStore.saveChallenge('authentication', options.challenge);
    res.setHeader('Cache-Control','no-store');
    return res.json({ options, challenge: options.challenge });
  } catch {
    return res.status(503).json({ error: 'Préparation de la vérification passkey impossible.' });
  }
});

app.post('/api/owner/webauthn/auth/verify', ownerWebAuthnLimiter, authenticateBayeOwner, async (req,res) => {
  if (!ownerWebAuthnStore || !ownerWebAuthnRpId) return res.status(503).json({ error: 'Sécurité OWNER WebAuthn non configurée.' });
  try {
    const { response, challenge } = req.body || {};
    if (!response || typeof challenge !== 'string' || !(await ownerWebAuthnStore.consumeChallenge('authentication', challenge))) {
      return res.status(400).json({ error: 'Challenge passkey absent, expiré ou déjà utilisé.' });
    }
    const credential = await ownerWebAuthnStore.getActiveCredential(response.id);
    if (!credential) return res.status(401).json({ error: 'Passkey OWNER inconnue ou révoquée.' });
    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: ownerWebAuthnOrigin,
      expectedRPID: ownerWebAuthnRpId,
      credential,
      requireUserVerification: true
    });
    if (!verification.verified || !verification.authenticationInfo.userVerified) {
      return res.status(401).json({ error: 'Vérification locale de la passkey refusée.' });
    }
    const updated = await ownerWebAuthnStore.updateCredentialCounter(
      credential.id,
      credential.counter,
      verification.authenticationInfo.newCounter
    );
    if (!updated) return res.status(401).json({ error: 'Passkey OWNER désactivée.' });
    const session = await ownerWebAuthnStore.createSession();
    res.setHeader('Cache-Control','no-store');
    return res.json({ authenticated: true, sessionToken: session.token, expiresIn: session.expiresIn });
  } catch {
    return res.status(401).json({ error: 'Authentification passkey non validée.' });
  }
});

app.post('/api/owner/logout', authenticateBayeOwnerSession, async (req,res) => {
  try {
    await ownerWebAuthnStore.revokeSession(req.bayeOwnerSessionToken);
    return res.json({ loggedOut: true });
  } catch {
    return res.status(503).json({ error: 'Fermeture de session impossible.' });
  }
});

// Persistent admin access stays disabled until DATABASE_URL is configured.
const ownerAdminPool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 5000 })
  : null;
const ownerAdminStore = ownerAdminPool ? createOwnerAdminStore({ pool: ownerAdminPool }) : null;
const accountQuotaStore = ownerAdminPool ? createAccountQuotaStore({ pool: ownerAdminPool }) : null;
durableTaskQueue = ownerAdminPool && typeof process.env.BAYE_TASK_QUEUE_HMAC_SECRET==='string' && Buffer.byteLength(process.env.BAYE_TASK_QUEUE_HMAC_SECRET,'utf8')>=32
  ? createDurableControlledTaskQueue({pool:ownerAdminPool,hmacSecret:process.env.BAYE_TASK_QUEUE_HMAC_SECRET})
  : null;
function accountBearer(req) {
  const value = req.get('authorization') || '';
  const match = /^Bearer (\S+)$/.exec(value);
  return match ? match[1] : null;
}
async function authenticateAccount(req, res, next) {
  if (!accountQuotaStore) return res.status(503).json({ error: 'Les comptes BAYE ne sont pas configurés.' });
  const token = accountBearer(req);
  if (!token) return res.status(401).json({ error: 'Connexion requise.' });
  try {
    const account = await accountQuotaStore.authenticate(token);
    if (!account) return res.status(401).json({ error: 'Session invalide ou expirée.' });
    req.bayeAccount = account;
    req.bayeAccountToken = token;
    return next();
  } catch {
    return res.status(503).json({ error: 'Authentification momentanément indisponible.' });
  }
}

let accountConversationStore = null;
const conversationKeyringConfigured = Boolean(process.env.BAYE_CONVERSATION_ENCRYPTION_KEYS || process.env.BAYE_CONVERSATION_ENCRYPTION_KEY);
if (ownerAdminPool && conversationKeyringConfigured) {
  try {
    const keyringConfig = process.env.BAYE_CONVERSATION_ENCRYPTION_KEYS ? JSON.parse(process.env.BAYE_CONVERSATION_ENCRYPTION_KEYS) : null;
    accountConversationStore = createAccountConversationStore({
      pool: ownerAdminPool,
      encryptionKey: process.env.BAYE_CONVERSATION_ENCRYPTION_KEY,
      encryptionKeys: keyringConfig?.keys,
      activeKeyVersion: keyringConfig?.activeVersion ?? 1,
    });
  } catch (error) {
    console.error('BAYE conversation storage disabled: invalid encryption configuration.', error?.message || error);
  }
}
app.use('/api/conversations', createAccountConversationRouter({
  store: accountConversationStore,
  authenticateAccount,
}));
const authenticateBayeAdmin = ownerAdminStore
  ? createOwnerAdminAuthenticator({ store: ownerAdminStore })
  : (_req,res) => res.status(503).json({ error: 'Persistent admin storage is not configured.' });

function requireOwnerAdminStore(_req,res,next) {
  if (!ownerAdminStore) return res.status(503).json({ error: 'Persistent admin storage is not configured.' });
  return next();
}

app.get('/api/owner/admin/access', authenticateBayeAdmin, (req,res) => {
  res.setHeader('Cache-Control','no-store');
  return res.json({
    authenticated:true,
    principal:{id:req.bayePrincipal.id,role:req.bayePrincipal.role},
    permissions:req.bayePrincipal.permissions
  });
});

app.get('/api/owner/audit', authenticateBayeOwnerSession, requireOwnerAdminStore, async (req,res) => {
  try {
    const parseInteger = (value, fallback) => {
      if (value === undefined) return fallback;
      if (typeof value !== 'string' || !/^\d+$/.test(value)) return NaN;
      return Number(value);
    };
    const page = parseInteger(req.query.page, 1);
    const pageSize = parseInteger(req.query.pageSize, 25);
    if (!Number.isSafeInteger(page) || page < 1 || page > 100000
        || !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      return res.status(400).json({ error: 'Pagination audit invalide.' });
    }
    const result = await ownerAdminStore.listAudit({
      page, pageSize,
      actorId: req.query.actorId ?? null,
      action: req.query.action ?? null,
      targetType: req.query.targetType ?? null,
    });
    res.setHeader('Cache-Control','no-store');
    return res.json(result);
  } catch (error) {
    if (error instanceof TypeError) return res.status(400).json({ error: error.message });
    return res.status(503).json({ error: 'Unable to read owner audit log.' });
  }
});

app.get('/api/owner/admins', authenticateBayeOwnerSession, requireOwnerAdminStore, async (_req,res) => {
  try {
    return res.json({ admins: await ownerAdminStore.listAdmins() });
  } catch {
    return res.status(503).json({ error: 'Unable to read administrator registry.' });
  }
});

app.post('/api/owner/admins', authenticateBayeOwnerSession, requireOwnerAdminStore, async (req,res) => {
  try {
    const result = await ownerAdminStore.createAdmin({
      input: req.body,
      actor: req.bayePrincipal
    });
    res.setHeader('Cache-Control','no-store');
    return res.status(201).json({
      admin: result.admin,
      credential: result.credential,
      credentialNotice: 'Copy this credential now. It will not be displayed again.'
    });
  } catch (error) {
    if (error instanceof TypeError) return res.status(400).json({ error: error.message });
    if (error?.message === 'ADMIN_ALREADY_EXISTS') return res.status(409).json({ error: 'An administrator with this email already exists.' });
    return res.status(503).json({ error: 'Unable to create administrator.' });
  }
});

app.delete('/api/owner/admins/:id', authenticateBayeOwnerSession, requireOwnerAdminStore, async (req,res) => {
  try {
    const result = await ownerAdminStore.revokeAdmin({
      adminId: req.params.id,
      actor: req.bayePrincipal,
      reason: req.body?.reason ?? null
    });
    if (!result) return res.status(404).json({ error: 'Administrator not found.' });
    return res.json({ revoked: true, ...result });
  } catch (error) {
    if (error instanceof TypeError) return res.status(400).json({ error: error.message });
    return res.status(503).json({ error: 'Unable to revoke administrator.' });
  }
});

// BAYE Memory Engine: all write/search access is protected by a separately configured token.
const memoryEngine=new MemoryEngine();
app.use('/api/memory', (req,res,next)=>{
  const token=process.env.BAYE_MEMORY_TOKEN;
  if(typeof token!=='string'||token.length<32)return res.status(503).json({error:'Memory access token is not securely configured.'});
  if(!secureBearerMatch(req,token))return res.status(401).json({error:'Unauthorized'});
  next();
});
app.get('/api/memory/status',async(req,res)=>{try{res.json(await memoryEngine.status());}catch(_){res.status(500).json({error:'Memory status unavailable.'});}});
app.get('/api/memory/search',async(req,res)=>{try{res.json({items:await memoryEngine.search(typeof req.query.q==='string'?req.query.q:'')});}catch(err){res.status(400).json({error:err.message});}});
app.post('/api/memory',async(req,res)=>{try{res.status(201).json(await memoryEngine.add(req.body||{}));}catch(err){res.status(400).json({error:err.message});}});
app.delete('/api/memory/:id',async(req,res)=>{try{const removed=await memoryEngine.remove(req.params.id);res.json({removed});}catch(err){res.status(400).json({error:err.message});}});
app.delete('/api/memory',async(req,res)=>{try{await memoryEngine.clear();res.json({cleared:true});}catch(_){res.status(500).json({error:'Unable to clear memory.'});}});

app.get('/api/capabilities', (_req,res)=>{const media=getMediaProviderStatus(),vision=getVisionCapabilityStatus(),providers=getAIProviderStatus();res.json({ ...getBayeCapabilityCatalog(), providers, media, vision, global:getGlobalCapabilityCatalog({media,vision,providers}), quantum: {...getQuantumRuntimeStatus(), circuitValidationAvailable:true} });});


// BAYE autonomous monitoring: restricted endpoint; secret must be configured in Render.
app.get('/api/sentinel/status', (req,res)=>{
  const secret=process.env.BAYE_MONITOR_SECRET;
  if(typeof secret!=='string'||secret.length<32)return res.status(503).json({error:'Monitoring access secret is not securely configured'});
  if(!secureBearerMatch(req,secret))return res.status(401).json({error:'Unauthorized'});
  res.json(getMonitorStatus());
});
app.get('/api/sentinel/history', (req,res)=>{
  const secret=process.env.BAYE_MONITOR_SECRET;
  if(typeof secret!=='string'||secret.length<32)return res.status(503).json({error:'Monitoring access secret is not securely configured'});
  if(!secureBearerMatch(req,secret))return res.status(401).json({error:'Unauthorized'});
  res.json({items:getMonitorHistory()});
});
app.get('/api/monitor/check', async (req,res)=>{
  const secret=process.env.BAYE_MONITOR_SECRET;
  if(typeof secret!=='string'||secret.length<32)return res.status(503).json({error:'Monitoring access secret is not securely configured'});
  if(!secureBearerMatch(req,secret))return res.status(401).json({error:'Unauthorized'});
  try { res.json(await runMonitor()); }
  catch(_err){ res.status(500).json({error:'Monitoring check failed'}); }
});

app.get('/api/subscription-plans', (_req,res)=>res.json({plans:publicPlanCatalog(),billing:'disabled',accountQuotas:accountQuotaStore?'available':'database_not_configured',note:'Paid checkout remains disabled until verified payment providers are configured.'}));
app.post('/api/accounts/register', async (req,res)=>{
  if(!accountQuotaStore)return res.status(503).json({error:'Les comptes BAYE ne sont pas configurés.'});
  try { const account=await accountQuotaStore.register(req.body?.email,req.body?.password); return res.status(201).json({account:{id:account.id,email:account.email,plan:account.plan_id,createdAt:account.created_at}}); }
  catch(error){ return res.status(error.status||500).json({error:error.status?error.message:'Création du compte impossible.'}); }
});
app.post('/api/accounts/login', async (req,res)=>{
  if(!accountQuotaStore)return res.status(503).json({error:'Les comptes BAYE ne sont pas configurés.'});
  try { return res.json(await accountQuotaStore.login(req.body?.email,req.body?.password)); }
  catch(error){ return res.status(error.status||500).json({error:error.status?error.message:'Connexion impossible.'}); }
});
app.get('/api/accounts/me', authenticateAccount, (req,res)=>res.json({account:{id:req.bayeAccount.id,email:req.bayeAccount.email,plan:req.bayeAccount.plan_id}}));
app.post('/api/accounts/logout', authenticateAccount, async (req,res)=>{
  try { await accountQuotaStore.logout(req.bayeAccountToken); return res.json({loggedOut:true}); }
  catch { return res.status(503).json({error:'Déconnexion impossible.'}); }
});
app.get('/api/subscription-usage', async (req,res)=>{
  const token=accountBearer(req);
  if(token)return authenticateAccount(req,res,async()=>{try{return res.json(await accountQuotaStore.usage(req.bayeAccount,SUBSCRIPTION_PLANS[req.bayeAccount.plan_id]?.quotas||SUBSCRIPTION_PLANS.free.quotas));}catch{return res.status(503).json({error:'Usage indisponible.'});}});
  return res.json(quotaUsage(req.ip));
});
function enforceFreeQuota(type){return async(req,res,next)=>{
  const quotaType=typeof type==='function'?type(req):type;
  const token=accountBearer(req);
  if(token)return authenticateAccount(req,res,async()=>{
    const plan=SUBSCRIPTION_PLANS[req.bayeAccount.plan_id]||SUBSCRIPTION_PLANS.free;
    try {
      const result=await accountQuotaStore.consumeQuota(req.bayeAccount,quotaType,plan.quotas);
      if(!result.allowed)return res.status(429).json({error:result.reason==='feature_not_included'?'Cette fonctionnalité n’est pas incluse dans votre offre.':'Quota mensuel atteint.',quota:result});
      let refunded=false;
      const refund=()=>{
        if(refunded)return;
        refunded=true;
        accountQuotaStore.releaseQuota(req.bayeAccount,quotaType,req.quota?.period)
          .catch(error=>console.error('BAYE account quota refund failed',error?.message||error));
      };
      res.once('finish',()=>{if(res.statusCode<200||res.statusCode>=300)refund();});
      req.quota=result;
      return next();
    } catch { return res.status(503).json({error:'Contrôle du quota indisponible.'}); }
  });
  const identity=req.ip;
  const result=consumeFreeQuota(identity,quotaType);
  if(!result.allowed)return res.status(429).json({error:result.reason==='feature_not_included'?'Cette fonctionnalité est réservée aux abonnements payants.':'Quota gratuit atteint. Abonnez-vous pour continuer.',quota:result});
  let refunded=false;
  const refund=()=>{if(!refunded){refunded=true;refundFreeQuota(identity,quotaType);}};
  res.once('finish',()=>{if(res.statusCode<200||res.statusCode>=300)refund();});
  req.quota=result;
  return next();
};}

// BAYE Payments: safe public catalog only; checkout and verification stay disabled until a provider is configured.
app.get('/api/payment-methods', (_req,res)=>res.json({
  paymentSystem:'BAYE Payment Security Core',
  status:'not_configured',
  methods:[
    {id:'wave',name:'Wave',status:'planned'},
    {id:'orange_money',name:'Orange Money',status:'planned'},
    {id:'card',name:'Visa / Mastercard',status:'planned'},
    {id:'paypal',name:'PayPal',status:'planned'},
    {id:'apple_pay',name:'Apple Pay',status:'planned'},
    {id:'google_pay',name:'Google Pay',status:'planned'},
    {id:'djamo',name:'Djamo',status:'needs_provider_validation'}
  ],
  securityPolicy:'No subscription is activated by a user statement, screenshot, or unverified callback. Server-side provider verification is required.'
}));


// BAYE Payment Verification Core v1: verification rules and transaction state primitives.
// Provider webhook verification must be implemented with a provider-specific adapter before live payments.
const paymentStates = new Set(['pending','paid','failed','cancelled','refunded']);
function validatePaymentRecord(record){
  if(!record||typeof record!=='object')return {valid:false,reason:'invalid_record'};
  if(typeof record.transactionId!=='string'||! /^[a-zA-Z0-9_-]{8,200}$/.test(record.transactionId))return {valid:false,reason:'invalid_transaction_id'};
  if(!Number.isSafeInteger(record.amount)||record.amount<=0)return {valid:false,reason:'invalid_amount'};
  if(typeof record.currency!=='string'||! /^[A-Z]{3}$/.test(record.currency))return {valid:false,reason:'invalid_currency'};
  if(!paymentStates.has(record.status))return {valid:false,reason:'invalid_status'};
  return {valid:true};
}
app.post('/api/payment-verification/check-record', (req,res)=>{
  // This endpoint validates record structure only; it does not authenticate a provider payment.
  const result=validatePaymentRecord(req.body);
  res.status(result.valid?200:400).json({valid:result.valid,reason:result.reason||'record_structure_valid',verification:'structure_only',paymentActivationAllowed:false});
});
app.get('/api/payment-verification/status', (_req,res)=>res.json({
  core:'BAYE Payment Verification Core v1',
  mode:'structure_validation_only',
  providerAdaptersConfigured:false,
  livePaymentVerification:false,
  activationRequiresVerifiedProviderWebhook:true,
  checks:['transaction id format','positive integer amount','ISO currency code format','known transaction status'],
  note:'Record validation is not proof of payment. Live activation requires provider authentication, amount/currency/order matching, replay protection, and persistent transaction storage.'
}));


app.use('/api/academy', createAcademyRouter({ callAI }));

function sendAIProviderError(res, error) {
  if (!(error instanceof AIProviderError)) return false;
  const mapped = getAIProviderErrorResponse(error);
  if (!mapped) return false;
  if (mapped.retryAfterSeconds !== null) res.setHeader('Retry-After', String(mapped.retryAfterSeconds));
  res.status(mapped.status).json(mapped.body);
  return true;
}

async function callAI({key,endpoint,model,messages,max_tokens=4096,temperature=0.4}){
  return requestAICompletion({
    primary: { key, endpoint, model },
    messages,
    max_tokens,
    temperature
  });
}
// Generate a bounded application manifest; generated code is never executed here.
app.post('/api/projects/generate', generationLimiter, enforceFreeQuota('text'), async (req,res)=>{
  try{
    const checked=validateAppBuilderPrompt(req.body?.prompt);
    if(!checked.valid)return res.status(400).json({error:checked.reason,limit:checked.limit||null});
    const key=process.env.AI_API_KEY;
    if(!key)return res.status(503).json({error:'Le moteur IA n’est pas configuré.'});
    const endpoint=(process.env.AI_API_BASE_URL||'https://api.openai.com/v1').replace(/\u002f$/,'')+'/chat/completions';
    const model=process.env.AI_MODEL||'gpt-4o-mini';
    const generated=await callAI({key,endpoint,model,messages:[
      {role:'system',content:buildAppBuilderInstruction()},
      {role:'user',content:checked.prompt}
    ],max_tokens:7000,temperature:0.25});
    const result=parseGeneratedProject(generated.piece);
    if(!result.passed)return res.status(502).json({error:'Manifest d’application invalide. Réessaie avec une demande plus précise.',validation:result});
    res.json({...result,model:generated.model||model,provider:generated.providerId||'primary'});
  }catch(err){if(sendAIProviderError(res,err))return;console.error('BAYE app builder error',err);res.status(502).json({error:'BAYE Builder n’a pas pu générer le projet.'});}
});

// AppBuilder build test: static preflight by default; opt-in isolated sandbox execution only.
app.post('/api/projects/build-test', generationLimiter, async (req,res)=>{
  try{
    const preflight=await inspectBuildTestRequest(req.body?.files);
    if(!preflight.passed)return res.status(422).json(preflight);
    if(process.env.BAYE_RENDER_SANDBOX_ENABLED!=='true')return res.status(200).json(preflight);
    const sandbox=await createConfiguredRenderSandboxAdapter();
    if(!sandbox)return res.status(200).json(preflight);
    const result=await runProjectBuildTest(req.body?.files,{sandbox,timeoutMs:30_000});
    return res.status(result.passed?200:422).json({...result,executionEnabled:true,buildVerified:result.passed});
  }catch(err){
    console.error('BAYE project build test error',err?.message||err);
    return res.status(503).json({passed:false,stage:'sandbox_configuration',issues:[{code:'SANDBOX_UNAVAILABLE'}],scope:'sandbox_build_test',executionEnabled:process.env.BAYE_RENDER_SANDBOX_ENABLED==='true',buildVerified:false});
  }
});

app.post('/api/chat', generationLimiter, enforceFreeQuota(req => resolveChatQuotaType(req.body)), async (req,res)=>{
  try{
    const checked=validateChatMessages(req.body?.messages);
    if(!checked.valid)return res.status(400).json({error:checked.reason});
    const allowedChatKinds=['Conversation','Texte','Idée de projet','Plan','Code','Message'];
    const requestedKind=req.body?.kind===undefined?'Conversation':req.body.kind;
    if(typeof requestedKind!=='string'||!allowedChatKinds.includes(requestedKind))return res.status(400).json({error:'Type de demande invalide. Choisis un mode BAYE autorisé.'});
    const lastUser=checked.messages.filter(message=>message.role==='user').at(-1);
    const userPrompt=checked.lastUserText || lastUser.content;
    const visionStatus=getVisionCapabilityStatus();
    const mediaStatus=getMediaProviderStatus();
    const handoff=resolveGlobalCapability(userPrompt,{hasAttachments:checked.hasAttachments,media:mediaStatus,providers:getAIProviderStatus()});
    if(handoff){
      return res.json({
        handled:true,
        result:handoff.message+' La demande n’a pas encore été exécutée. Ouvre le module indiqué, vérifie ses conditions, puis valide toi-même la soumission.',
        kind:'global_module_handoff',
        provider:'baye-global-router',
        generated:false,
        capability:{id:handoff.id,status:handoff.status,executionStarted:false},
        handoff
      });
    }

    if(checked.hasAttachments&&!visionStatus.configured){
      return res.status(503).json({
        code:'VISION_NOT_CONFIGURED',
        error:'Le module Vision n’est pas encore activé dans BAYE. Aucun média n’a été transmis au moteur BAYE.'
      });
    }

    // Multimodal messages bypass text-only local intent handlers. Text-only messages keep
    // the existing local-first path unchanged.
    const domainContext=buildDomainSystemPrompt(requestedKind,userPrompt);
    const localResponse=checked.hasAttachments?null:resolveLocalChat(checked.messages);
    if(localResponse){
      return res.json({
        ...localResponse,
        domainRouting:domainContext.route,
        requestKind:requestedKind,
        conversation:{scope:'current-session',messagesAccepted:checked.messages.length,handledLocally:true}
      });
    }

    const key=process.env.AI_API_KEY;
    if(!key&&!checked.hasAttachments){
      return res.status(200).json({
        ...buildProviderUnavailableReply('AI_PROVIDER_NOT_CONFIGURED'),
        domainRouting:domainContext.route,
        requestKind:requestedKind,
        conversation:{scope:'current-session',messagesAccepted:checked.messages.length,handledLocally:true}
      });
    }
    const endpoint=(process.env.AI_API_BASE_URL||'https://api.openai.com/v1').replace(/\u002f$/,'')+'/chat/completions';
    const model=process.env.AI_MODEL||'gpt-4o-mini';
    const instruction=buildStudioInstruction({kind:requestedKind,prompt:userPrompt,context:{conversationHistoryIncluded:true,historyScope:'current client session only',configuredAIProvider:true,visionInput:checked.hasAttachments}});
    const requestMessages=[
      {role:'system',content:domainContext.systemPrompt+'\\n\\n'+instruction+'\\n\\nTu participes à un véritable dialogue. Réponds au dernier message en tenant compte de tout l’historique fourni. Ne répète pas inutilement le contexte. N’invente aucune mémoire hors de cet historique.'},
      ...checked.messages
    ];
    const response=checked.hasAttachments
      ? await analyzeCloudflareVision({messages:requestMessages})
      : await callAI({key,endpoint,model,messages:requestMessages,max_tokens:5000,temperature:0.65});
    const verification=verifyTextOutput(response.piece,{label:'chat_response',maxLength:50000});
    if(!verification.passed)return res.status(502).json({error:'BAYE a produit une réponse invalide. Réessaie.'});
    const qualityEvaluation=evaluateStudioResponse({prompt:userPrompt,output:response.piece,context:getBayeFactualContext()});
    res.json({result:response.piece,model:response.model||model,provider:response.providerId||'primary',conversation:{scope:'current-session',messagesAccepted:checked.messages.length,handledLocally:false},domainRouting:domainContext.route,requestKind:requestedKind,verification:{passed:true,scope:'structural_only'},qualityEvaluation});
  }catch(err){
    if(err instanceof VisionProviderError){
      return res.status(err.status||503).json({code:err.code,error:err.publicMessage||'Le moteur Vision est indisponible.'});
    }
    if(err instanceof AIProviderError){
      const mapped=getAIProviderErrorResponse(err);
      if(mapped?.retryAfterSeconds!==null&&mapped?.retryAfterSeconds!==undefined)res.setHeader('Retry-After',String(mapped.retryAfterSeconds));
      return res.status(200).json({
        ...buildProviderUnavailableReply(err.code),
        requestKind:typeof req.body?.kind==='string'?req.body.kind:'Conversation',
        conversation:{scope:'current-session',messagesAccepted:Array.isArray(req.body?.messages)?req.body.messages.length:0,handledLocally:true}
      });
    }
    console.error('BAYE chat error',err);
    res.status(502).json({error:'BAYE n’a pas pu répondre. Réessaie plus tard.'});
  }
});

app.post('/api/generate', generationLimiter, enforceFreeQuota('text'), async (req,res)=>{
  try {
    const {prompt,kind='Texte'}=req.body||{};
    if(typeof prompt!=='string'||!prompt.trim()) return res.status(400).json({error:'Écris une demande avant de générer.'});
    if(typeof kind!=='string'||kind.length>80)return res.status(400).json({error:'Type de création invalide.'});
    if(prompt.length>8000) return res.status(400).json({error:'Demande trop longue (maximum 8 000 caractères).'});
    const routed = buildDomainSystemPrompt(kind, prompt);
    if (process.env.BAYE_GIGUK_ENABLED === 'true') {
      try {
        const normalizedKind = kind.toLowerCase();
        const taskType = /code|programm|développ|software/.test(normalizedKind) ? 'code'
          : /analys|research|recherche/.test(normalizedKind) ? 'analysis'
          : /plan|stratég|strategie/.test(normalizedKind) ? 'plan'
          : 'general';
        const gigukResult = await runGiguk({ goal: prompt, taskType, outputFormat: 'text' });
        const outputVerification = verifyTextOutput(gigukResult.output, { label: 'giguk_generation_result', maxLength: 100000 });
        if (!outputVerification.passed) return res.status(502).json({ code: 'GIGUK_INVALID_OUTPUT', error: 'GIGUÉK a produit une sortie invalide. Réessaie.' });
        const qualityEvaluation = evaluateStudioResponse({ prompt, output: gigukResult.output, context: getBayeFactualContext() });
        return res.json({
          result: gigukResult.output,
          model: gigukResult.engine || gigukResult.core,
          provider: 'giguk',
          core: { name: gigukResult.core, version: gigukResult.version },
          domain: routed.route,
          partial: false,
          verification: { passed: true, scope: 'structural_only', checks: outputVerification.checks },
          qualityEvaluation
        });
      } catch (err) {
        const status = Number.isInteger(err?.status) ? err.status : 502;
        return res.status(status).json({
          code: typeof err?.code === 'string' ? err.code : 'GIGUK_ERROR',
          error: err?.message || 'GIGUÉK n’a pas pu traiter cette demande.'
        });
      }
    }

    const key=process.env.AI_API_KEY;
    if(!key) return res.status(503).json({error:'Le moteur IA n’est pas encore configuré. Réessaie plus tard.'});
    const endpoint=(process.env.AI_API_BASE_URL||'https://api.openai.com/v1').replace(/\/$/,'')+'/chat/completions';
    const model=process.env.AI_MODEL||'gpt-4o-mini';
    let output='',finishReason='stop',actualModel=model,providerId='primary';
    const messages=[{role:'system',content:routed.systemPrompt+'\\n\\n'+buildStudioInstruction({kind,prompt,context:{configuredAIProvider:Boolean(process.env.AI_API_KEY),configuredMediaProviders:{image:Boolean(process.env.CLOUDFLARE_ACCOUNT_ID&&process.env.CLOUDFLARE_API_TOKEN),video:Boolean(process.env.FAL_KEY)}}})},{role:'user',content:prompt}];
    for(let part=0;part<3;part++){
      const response=await callAI({key,endpoint,model,messages,max_tokens:8192,temperature:0.7});
      output+=response.piece;finishReason=response.finishReason;actualModel=response.model||actualModel;providerId=response.providerId||providerId;
      if(finishReason!=='length'||part===2)break;
      messages.push({role:'assistant',content:response.piece},{role:'user',content:'Continue exactly where you stopped, without repeating. Complete the answer.'});
    }
    const outputVerification=verifyTextOutput(output,{label:'generation_result',maxLength:100000});
    if(!outputVerification.passed)return res.status(502).json({error:'BAYE a produit une sortie invalide. Réessaie.',verification:outputVerification});
    const qualityEvaluation=evaluateStudioResponse({prompt,output,context:getBayeFactualContext()});
    res.json({result:output,model:actualModel,provider:providerId,core:getCoreInfo(),domain:routed.route,partial:finishReason==='length',verification:{passed:true,scope:'structural_only',checks:outputVerification.checks},qualityEvaluation});
  } catch(err){if(sendAIProviderError(res,err))return;console.error('BAYE gateway error',err);res.status(502).json({error:'Le moteur IA rencontre un problème. Réessaie plus tard.'});}
});

// BAYE Agent: two-call cost-conscious workflow (plan + final with built-in quality review).
app.post('/api/agent', generationLimiter, enforceFreeQuota('agent'), async (req,res)=>{
  try{
    const {prompt,kind='Texte'}=req.body||{};
    if(typeof prompt!=='string'||!prompt.trim())return res.status(400).json({error:'Écris un objectif avant de lancer BAYE Agent.'});
    if(typeof kind!=='string'||kind.length>80)return res.status(400).json({error:'Type de création invalide.'});
    if(prompt.length>4000)return res.status(400).json({error:'Objectif trop long (maximum 4 000 caractères).'});
    if (process.env.BAYE_GIGUK_ENABLED === 'true') {
      try {
        const planResult = await runGiguk({
          goal: 'Transforme cet objectif en un plan bref de 3 à 5 étapes réalisables en génération de texte uniquement. Ne planifie aucune action externe, aucun achat, aucune publication, aucune modification de compte ni commande système. Objectif : ' + prompt,
          taskType: 'plan',
          outputFormat: 'text'
        });
        const planVerification = verifyTextOutput(planResult.output, { label: 'giguk_agent_plan', maxLength: 3000 });
        if (!planVerification.passed) return res.status(502).json({ error: 'GIGUÉK Agent a produit un plan invalide. Réessaie.' });

        const normalizedKind = kind.toLowerCase();
        const taskType = /code|programm|développ|software/.test(normalizedKind) ? 'code'
          : /analys|research|recherche/.test(normalizedKind) ? 'analysis'
          : /plan|stratég|strategie/.test(normalizedKind) ? 'plan'
          : 'general';
        const finalResult = await runGiguk({
          goal: 'Objectif : ' + prompt + '\nPlan préparé :\n' + planResult.output + '\nRéalise ce plan en texte. Vérifie les erreurs, omissions, contradictions et affirmations incertaines. Ne prétends pas avoir réalisé d’action externe ni consulté des sources.',
          taskType,
          outputFormat: 'text'
        });
        const outputVerification = verifyTextOutput(finalResult.output, { label: 'giguk_agent_result', maxLength: 100000 });
        if (!outputVerification.passed) return res.status(502).json({ error: 'GIGUÉK Agent a produit un résultat invalide. Réessaie.' });
        const qualityEvaluation = evaluateStudioResponse({ prompt, output: finalResult.output, context: getBayeFactualContext() });
        return res.json({
          plan: planResult.output,
          result: finalResult.output,
          model: finalResult.engine || finalResult.core,
          provider: 'giguk',
          core: { name: finalResult.core, version: finalResult.version },
          verification: { passed: true, scope: 'structural_only', planChecks: planVerification.checks, resultChecks: outputVerification.checks },
          qualityEvaluation
        });
      } catch (err) {
        const status = Number.isInteger(err?.status) ? err.status : 502;
        return res.status(status).json({
          code: typeof err?.code === 'string' ? err.code : 'GIGUK_AGENT_ERROR',
          error: err?.message || 'GIGUÉK Agent n’a pas pu terminer cette mission.'
        });
      }
    }

    const key=process.env.AI_API_KEY;
    if(!key)return res.status(503).json({error:'Le moteur IA n’est pas configuré.'});
    const endpoint=(process.env.AI_API_BASE_URL||'https://api.openai.com/v1').replace(/\/$/,'')+'/chat/completions';
    const model=process.env.AI_MODEL||'gpt-4o-mini';
    const planResponse=await callAI({key,endpoint,model,messages:[
      {role:'system',content:'Tu es BAYE Agent, planificateur. Transforme l’objectif en plan bref de 3 à 5 étapes réalisables en génération de texte uniquement. Ne planifie aucune action externe, aucun achat, aucune publication, aucune modification de compte ni commande système. Retourne une liste numérotée simple.'},
      {role:'user',content:prompt}
    ],max_tokens:900,temperature:0.2});
    const plan=planResponse.piece;
    const planVerification=verifyTextOutput(plan,{label:'plan',maxLength:12000});
    if(!planVerification.passed)return res.status(502).json({error:'BAYE Agent a produit un plan invalide. Réessaie.',verification:planVerification});
    const finalResponse=await callAI({key,endpoint,model,messages:[
      {role:'system',content:buildBayeCorePrompt(kind)+' Tu es BAYE Agent. Réalise le plan fourni. Avant de répondre, vérifie silencieusement les erreurs, omissions, contradictions, sécurité et affirmations non vérifiées; corrige-les. Ne prétends pas avoir réalisé d actions externes ni consulté des sources. Retourne directement la réponse finale.'},
      {role:'user',content:'Objectif : '+prompt+'\nPlan :\n'+plan}
    ],max_tokens:4500,temperature:0.4});
    const outputVerification=verifyTextOutput(finalResponse.piece,{label:'final_response',maxLength:40000});
    if(!outputVerification.passed)return res.status(502).json({error:'BAYE Agent a produit une réponse invalide. Réessaie.',verification:outputVerification});
    const qualityEvaluation=evaluateStudioResponse({prompt,output:finalResponse.piece,context:getBayeFactualContext()});
    res.json({result:finalResponse.piece,plan,model:finalResponse.model||model,provider:finalResponse.providerId||'primary',core:{...getCoreInfo(),agentMode:'prompted-review-plus-structural-verification',steps:2},verification:{passed:true,scope:'structural_only',plan:planVerification,result:outputVerification},qualityEvaluation});
  }catch(err){if(sendAIProviderError(res,err))return;console.error('BAYE agent error',err);res.status(502).json({error:'BAYE Agent n’a pas pu terminer. Réessaie plus tard.'});}
});
const falModels = {image:'fal-ai/flux/schnell',video:'fal-ai/kling-video/v2.1/standard/text-to-video'};
app.post('/api/media/generate', mediaLimiter, enforceFreeQuota(req=>req.body?.type==='video'?'video':'image'), async (req,res)=>{
  try {
    const {prompt,type='image',image_url}=req.body||{};
    if(typeof prompt!=='string'||!prompt.trim()) return res.status(400).json({error:'Prompt requis.'});
    if(prompt.length>2048) return res.status(400).json({error:'Prompt trop long (maximum 2 048 caractères pour le modèle image).'});
    if(!['image','video'].includes(type)) return res.status(400).json({error:'Type invalide.'});
    if(type==='image'){
      const generated=await generateCloudflareImage({prompt:prompt.trim()});
      return res.json(generated);
    }
    const falKey=process.env.FAL_KEY;
    if(!falKey) return res.status(503).json({code:'VIDEO_PROVIDER_NOT_CONFIGURED',error:'La génération vidéo nécessite la configuration d’un fournisseur vidéo. Aucun coût ne sera déclenché automatiquement.'});
    if(image_url){
      if(typeof image_url!=='string'||image_url.length>2048||!(await validatePublicImageUrl(image_url)))return res.status(400).json({error:'L’image doit utiliser une URL HTTPS publique valide, sans port ni adresse locale.'});
    }
    const model=falModels.video,payload={prompt:prompt.trim()};if(image_url)payload.image_url=image_url;
    const upstream=await fetch('https://queue.fal.run/'+model,{method:'POST',headers:{Authorization:'Key '+falKey,'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(45000)});
    if(!upstream.ok){console.warn('fal video submission rejected',upstream.status);return res.status(502).json({code:'MEDIA_PROVIDER_REJECTED',error:'Le fournisseur vidéo externe a refusé cette demande. BAYE n’a pas pu lancer cette génération.'});}
    const data=await readJsonLimited(upstream);if(typeof data?.request_id!=='string'||! /^[a-zA-Z0-9_-]{1,200}$/.test(data.request_id))return res.status(502).json({error:'Le fournisseur vidéo a retourné un identifiant invalide.'});res.json({request_id:data.request_id,model,type,status_url:'/api/media/status?type=video&request_id='+encodeURIComponent(data.request_id)});
  }catch(err){
    if(err?.code==='MEDIA_NOT_CONFIGURED')return res.status(503).json({code:err.code,error:err.message});
    if(err?.code==='MEDIA_INVALID_PROMPT')return res.status(400).json({code:err.code,error:err.message});
    if(err?.code==='MEDIA_QUOTA_EXHAUSTED')return res.status(429).json({code:err.code,error:err.message});
    if(err?.code==='MEDIA_PROVIDER_REJECTED'||err?.code==='MEDIA_EMPTY_RESULT'){
      // Provider details contain only Cloudflare error codes/messages, never request headers or secrets.
      console.warn('BAYE Cloudflare image rejection',JSON.stringify({status:err.status||null,code:err.code,providerErrors:err.providerErrors||[]}));
      return res.status(502).json({
        code:err.code,
        error:err.message,
        provider_status:err.status||null,
        provider_errors:err.providerErrors||[]
      });
    }
    console.error('BAYE media error',err);res.status(500).json({error:'Erreur interne du générateur média.'});
  }
});
app.get('/api/media/status', mediaStatusLimiter, async (req,res)=>{
  try{
    const falKey=process.env.FAL_KEY;if(!falKey)return res.status(503).json({error:'Service vidéo non configuré.'});
    const {type,request_id}=req.query;if(type!=='video'||typeof request_id!=='string'||! /^[a-zA-Z0-9_-]{1,200}$/.test(request_id))return res.status(400).json({error:'Paramètres invalides.'});
    const model=falModels.video;const statusRes=await fetch('https://queue.fal.run/'+model+'/requests/'+request_id+'/status',{headers:{Authorization:'Key '+falKey},signal:AbortSignal.timeout(20000)});
    if(!statusRes.ok)return res.status(502).json({error:'Impossible de vérifier la génération.'});
    const status=await readJsonLimited(statusRes,1024*1024);if(status.status!=='COMPLETED')return res.json({status:status.status});
    const resultRes=await fetch('https://queue.fal.run/'+model+'/requests/'+request_id,{headers:{Authorization:'Key '+falKey},signal:AbortSignal.timeout(20000)});
    if(!resultRes.ok)return res.status(502).json({error:'Résultat indisponible.'});
    const result=await readJsonLimited(resultRes);res.json({status:'COMPLETED',result});
  }catch(err){console.error('BAYE media status error',err);res.status(500).json({error:'Erreur interne de vérification.'});}
});
// Normalize unexpected errors without exposing stack traces or secrets to clients.
app.use((err,req,res,next)=>{console.error('Unhandled API error',err?.message||err);if(res.headersSent)return next(err);res.status(500).json({error:'Erreur interne. Réessaie plus tard.'});});
const port=process.env.PORT||10000;app.listen(port,'0.0.0.0',()=>{console.log('BAYE AI gateway listening on '+port);startPeriodicMonitor();});