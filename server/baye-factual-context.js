/**
 * Versioned, deliberately small BAYE factual context.
 * Every repository fact names its source; owner-confirmed identity is labelled separately.
 * This data is prompt context, not independent proof of runtime behavior.
 */
export const BAYE_FACTUAL_CONTEXT_VERSION = '2026-11-29.g61.1';

export const BAYE_FACTUAL_CONTEXT = Object.freeze({
  version: BAYE_FACTUAL_CONTEXT_VERSION,
  updatedAt: '2026-11-29',
  identity: Object.freeze({
    product: 'BAYE',
    creatorDisplayName: 'Cheikh Ahmed Tidiané Touré',
    company: 'WEMAD',
    tagline: 'Une technologie au service des idées.',
    identityAuthority: 'owner_confirmed_project_identity',
    evidence: ['G61 issue #203 acceptance criterion; project-owner-confirmed canonical spelling']
  }),
  facts: Object.freeze([
    {
      id: 'product-platform',
      statement: 'BAYE est une plateforme numérique intelligente développée par WEMAD.',
      status: 'intégré non vérifié',
      evidence: ['README.md: product description and company']
    },
    {
      id: 'studio-text',
      statement: 'BAYE Studio génère des textes via un fournisseur IA externe configuré.',
      status: 'dépendant d’un fournisseur',
      evidence: ['README.md: Studio experience; server/index.js: POST /api/generate and AI provider adapter']
    },
    {
      id: 'motion-media',
      statement: 'BAYE Motion expose des parcours de génération d’images et de vidéos dont la disponibilité dépend de fournisseurs externes.',
      status: 'dépendant d’un fournisseur',
      evidence: ['README.md: Motion description; server/index.js: media generation routes and provider adapters']
    },
    {
      id: 'live-research',
      statement: 'La recherche internationale en direct avec citations vérifiables est un axe de développement, pas une capacité attestée dans cette version.',
      status: 'prévu',
      evidence: ['README.md: Capacités en développement']
    },
    {
      id: 'foundation-model',
      statement: 'Cette version de BAYE ne prétend pas être un nouveau modèle de fondation entraîné par WEMAD.',
      status: 'indisponible',
      evidence: ['README.md: Experience available in this version']
    },
    {
      id: 'billing',
      statement: 'La facturation et l’activation de paiements en direct ne sont pas configurées dans le parcours actuel.',
      status: 'indisponible',
      evidence: ['server/index.js: subscription-plans billing disabled; payment-methods status not_configured']
    }
  ]),
  verifiedClaimKeys: Object.freeze([]),
  prohibitedAsFactsWithoutEvidence: Object.freeze([
    'performance_metrics',
    'certifications',
    'named_customers',
    'partnerships',
    'measured_impact',
    'predictive_capabilities',
    'independent_model_training'
  ]),
  statusDefinitions: Object.freeze({
    'opérationnel': 'fonctionnement démontré par un test réel récent et traçable',
    'intégré non vérifié': 'code ou parcours présent, fonctionnement réel non démontré',
    'dépendant d’un fournisseur': 'nécessite un fournisseur externe et sa configuration',
    'prévu': 'objectif de développement non livré',
    'indisponible': 'absent ou non configuré dans le périmètre décrit',
    'inconnu': 'preuves insuffisantes pour conclure'
  }),
  limitation: 'Ce contexte est une photographie versionnée du dépôt et des éléments confirmés par le propriétaire. Il ne constitue ni une preuve de disponibilité en production ni une validation sémantique des réponses.'
});

export function getBayeFactualContext() {
  return BAYE_FACTUAL_CONTEXT;
}
