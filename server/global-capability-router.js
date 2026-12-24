const MODULE_ROUTES = Object.freeze([
  {
    id: 'motion.image',
    target: 'Motion',
    label: 'Ouvrir BAYE Motion · Image',
    patterns: [
      /\b(?:cr[eé]e|g[eé]n[eè]re|fabrique|dessine)\b.{0,60}\b(?:image|photo|illustration|visuel)\b/u,
      /\b(?:image|photo|illustration|visuel)\b.{0,60}\b(?:cr[eé]er|g[eé]n[eè]rer|fabriquer|dessiner)\b/u
    ],
    message: 'Cette demande relève de BAYE Motion pour la création d’image.'
  },
  {
    id: 'motion.video',
    target: 'Motion',
    label: 'Ouvrir BAYE Motion · Vidéo',
    patterns: [
      /\b(?:cr[eé]e|g[eé]n[eè]re|fabrique|produis)\b.{0,60}\b(?:vid[eé]o|clip|animation)\b/u,
      /\b(?:vid[eé]o|clip|animation)\b.{0,60}\b(?:cr[eé]er|g[eé]n[eè]rer|fabriquer|produire)\b/u
    ],
    message: 'Cette demande relève de BAYE Motion pour la création vidéo.'
  },
  {
    id: 'builder.generate',
    target: 'Builder',
    label: 'Ouvrir BAYE Builder',
    patterns: [
      /\b(?:cr[eé]e|construis|g[eé]n[eè]re|d[eé]veloppe)\b.{0,80}\b(?:application|site web|site internet|logiciel|plateforme)\b/u,
      /\b(?:application|site web|site internet|logiciel|plateforme)\b.{0,80}\b(?:cr[eé]er|construire|g[eé]n[eè]rer|d[eé]velopper)\b/u
    ],
    message: 'Cette demande relève de BAYE Builder pour préparer un projet logiciel.'
  },
  {
    id: 'academy.solve',
    target: 'Academy',
    label: 'Ouvrir BAYE Academy',
    patterns: [
      /\b(?:academy|cours|exercice|devoir|corrig[eé]|apprends|apprendre|explique-moi la le[cç]on)\b/u,
      /\b(?:r[eé]sous|corrige)\b.{0,60}\b(?:exercice|devoir|[eé]quation|probl[eè]me math[eé]matique)\b/u
    ],
    message: 'Cette demande peut être traitée dans BAYE Academy, avec les paramètres pédagogiques appropriés.'
  },
  {
    id: 'agent.run',
    target: 'Agent',
    label: 'Ouvrir BAYE Agent',
    patterns: [
      /\b(?:baye agent|agent baye|lance un agent|utilise un agent|d[eé]compose cette mission en travail agent)\b/u
    ],
    message: 'Cette demande explicite relève de BAYE Agent.'
  }
]);

const CAPABILITIES = Object.freeze([
  { id: 'core.greeting', module: 'BAYE CORE', status: 'operational_local', execution: 'deterministic_response', providerRequired: false, externalSideEffects: false },
  { id: 'core.identity', module: 'BAYE CORE', status: 'operational_local', execution: 'server_owned_identity', providerRequired: false, externalSideEffects: false },
  { id: 'core.calculator', module: 'BAYE CORE', status: 'operational_local', execution: 'deterministic', providerRequired: false, externalSideEffects: false },
  { id: 'core.text_stats', module: 'BAYE CORE', status: 'operational_local', execution: 'deterministic', providerRequired: false, externalSideEffects: false },
  { id: 'core.mission_plan', module: 'BAYE CORE', status: 'local_preparation_only', execution: 'deterministic_plan', providerRequired: false, externalSideEffects: false },
  { id: 'conversation.text', module: 'BAYE GLOBAL', status: 'provider_dependent', execution: 'generative_provider', providerRequired: true, externalSideEffects: false },
  { id: 'vision.image', module: 'BAYE VISION', status: 'explicit_configuration_required', execution: 'provider_vision', providerRequired: true, externalSideEffects: false },
  { id: 'vision.video_frames', module: 'BAYE VISION', status: 'sampled_frames_only', execution: 'provider_vision', providerRequired: true, externalSideEffects: false },
  { id: 'academy.solve', module: 'BAYE ACADEMY', status: 'provider_dependent', execution: 'specialized_provider_route', providerRequired: true, externalSideEffects: false },
  { id: 'agent.run', module: 'BAYE AGENT', status: 'provider_dependent', execution: 'specialized_provider_route', providerRequired: true, externalSideEffects: false },
  { id: 'builder.generate', module: 'BAYE BUILDER', status: 'provider_dependent', execution: 'provider_manifest_and_preflight', providerRequired: true, externalSideEffects: false },
  { id: 'motion.image', module: 'BAYE MOTION', status: 'provider_dependent', execution: 'image_generation', providerRequired: true, externalSideEffects: false },
  { id: 'motion.video', module: 'BAYE MOTION', status: 'provider_dependent_and_potentially_paid', execution: 'video_generation', providerRequired: true, externalSideEffects: false },
  { id: 'video.cleaner', module: 'BAYE VIDEO CLEANER', status: 'not_present_in_web_repository', execution: 'not_integrated', providerRequired: null, externalSideEffects: false }
]);

export function getGlobalCapabilityCatalog({ vision = null, media = null, providers = null } = {}) {
  return {
    version: '1.0.0',
    router: 'explicit_keyword_handoff',
    routesExecuteAutomatically: false,
    capabilities: CAPABILITIES.map(item => ({ ...item })),
    runtime: {
      visionConfigured: vision?.configured === true,
      imageProviderConfigured: media?.image?.configured === true,
      videoProviderConfigured: media?.video?.configured === true,
      generativeProviderConfigured: providers?.primaryConfigured === true
    },
    policy: 'A handoff only opens a specialized interface. The user must submit its form to start a provider request.'
  };
}

export function resolveGlobalCapability(prompt, { hasAttachments = false, media = null, providers = null } = {}) {
  if (hasAttachments || typeof prompt !== 'string' || !prompt.trim() || prompt.length > 6000) return null;
  const normalized = prompt.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  for (const route of MODULE_ROUTES) {
    if (!route.patterns.some(pattern => pattern.test(normalized))) continue;
    const capability = CAPABILITIES.find(item => item.id === route.id);
    let status = capability?.status || 'specialized_route_available';
    if (route.id === 'motion.image') status = media?.image?.configured === true ? 'provider_configured_quota_unverified' : 'provider_not_configured';
    if (route.id === 'motion.video') status = media?.video?.configured === true ? 'provider_configured_quota_unverified_potentially_paid' : 'provider_not_configured_potentially_paid';
    if (['academy.solve','agent.run','builder.generate'].includes(route.id)) status = providers?.primaryConfigured === true || providers?.fallbackConfigured === true ? 'provider_configured_quota_unverified' : 'provider_not_configured';

    return {
      id: route.id,
      target: route.target,
      label: route.label,
      message: route.message,
      status,
      handoff: true,
      executionStarted: false,
      requiresUserAction: true,
      prompt: prompt.trim()
    };
  }
  return null;
}
