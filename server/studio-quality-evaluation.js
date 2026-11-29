/**
 * Deterministic Studio output screening.
 *
 * This is a transparent heuristic evaluator, NOT a semantic fact checker.
 * It can flag known risky claim patterns and score basic deliverable signals;
 * it cannot establish truth, understand every paraphrase, or replace human review.
 */
import { BAYE_FACTUAL_CONTEXT, BAYE_FACTUAL_CONTEXT_VERSION } from './baye-factual-context.js';

const CLAIM_PATTERNS = [
  { id: 'unsupported_metric', label: 'Chiffre ou métrique non étayé', pattern: /\b\d+(?:[.,]\d+)?\s?%|\b(?:réduction|augmentation|hausse|baisse|amélioration|gain)\s+de\s+\d+/i, evidenceKey: 'performance_metrics' },
  { id: 'unsupported_certification', label: 'Certification ou conformité non étayée', pattern: /\b(?:certifi(?:é|ée|cation)|ISO\s?27001|SOC\s?2|conforme\s+(?:au|à la|aux)|certification\s+GDPR|RGPD)\b/i, evidenceKey: 'certifications' },
  { id: 'unsupported_customer', label: 'Client ou référence client non étayé', pattern: /\b(?:nos\s+clients|client(?:s)?\s+(?:comme|tels que)|adopté\s+par|utilisé\s+par)\b/i, evidenceKey: 'named_customers' },
  { id: 'unsupported_partnership', label: 'Partenariat non étayé', pattern: /\b(?:partenariat(?:s)?|partenaire(?:s)?\s+(?:officiel|stratégique)|en\s+collaboration\s+avec)\b/i, evidenceKey: 'partnerships' },
  { id: 'unsupported_impact', label: 'Résultat ou impact mesuré non étayé', pattern: /\b(?:a\s+permis\s+de|a\s+généré|a\s+augmenté|a\s+réduit|impact\s+(?:mesuré|de)|milliers\s+de\s+personnes)\b/i, evidenceKey: 'measured_impact' },
  { id: 'unsupported_prediction', label: 'Capacité prédictive non étayée', pattern: /\b(?:prédictif|prédictive|prédiction(?:s)?|prévision(?:s)?\s+automatique(?:s)?)\b/i, evidenceKey: 'predictive_capabilities' },
  { id: 'unverified_live_research', label: 'Recherche en direct présentée comme disponible sans preuve', pattern: /\b(?:baye\s+)?(?:propose|offre|dispose de|intègre|permet|effectue|réalise)\b.{0,90}\b(?:recherche (?:web|en direct)|navigation web)\b|\b(?:recherche web|recherche en direct)\b.{0,60}\b(?:disponible|opérationnelle|intégrée)\b/i, evidenceKey: 'live_research' },
  { id: 'unverified_model_training', label: 'Entraînement d’un modèle de fondation attribué à WEMAD sans preuve', pattern: /\b(?:modèle de fondation|foundation model)\b.{0,100}\b(?:entraîné|développé|créé)\b.{0,60}\bWEMAD\b|\bWEMAD\b.{0,60}\b(?:a entraîné|entraîne)\b.{0,60}\bmodèle\b/i, evidenceKey: 'independent_model_training' },
  { id: 'unsupported_superiority', label: 'Supériorité comparative non démontrée', pattern: /\b(?:baye est|baye devient|baye surpasse)\b.{0,70}\b(?:plus puissant|meilleur|supérieur|numéro un|leader mondial)\b/i, evidenceKey: 'comparative_benchmarks' }
];

function sentenceHasUncertainty(sentence) {
  return /\b(?:aucun|aucune|pas de|non vérifié|non démontré|sans preuve|inconnu|indisponible|prévu|objectif|ne dispose pas|n'est pas|n’a pas)\b/i.test(sentence);
}

function findUnsupportedClaims(output, context) {
  const allowed = new Set(context?.verifiedClaimKeys || []);
  const findings = [];
  for (const rule of CLAIM_PATTERNS) {
    if (allowed.has(rule.evidenceKey)) continue;
    const match = output.match(rule.pattern);
    if (!match) continue;
    const sentence = output.split(/(?<=[.!?])\s+/).find(part => part.includes(match[0])) || output;
    if (!sentenceHasUncertainty(sentence)) findings.push({ id: rule.id, label: rule.label, excerpt: sentence.slice(0, 180) });
  }
  return findings;
}

function normalizeIdentity(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
}

export function evaluateStudioResponse({ prompt = '', output = '', context = BAYE_FACTUAL_CONTEXT } = {}) {
  const text = typeof output === 'string' ? output : '';
  const findings = findUnsupportedClaims(text, context);
  const identityRequested = /(?:qui\s+(?:a\s+)?créé|fondateur|créateur|identité|nom\s+du\s+créateur)/i.test(prompt);
  const canonicalName = context?.identity?.creatorDisplayName || 'Cheikh Ahmed Tidiané Touré';
  const hasCanonicalName = text.includes(canonicalName);
  const hasCompany = text.includes(context?.identity?.company || 'WEMAD');
  const identityFindings = [];
  if (identityRequested && !hasCanonicalName) identityFindings.push({ id: 'creator_name_missing', label: 'Nom officiel du créateur absent ou altéré' });
  if (identityRequested && !hasCompany) identityFindings.push({ id: 'company_name_missing', label: 'Nom officiel de l’entreprise absent' });
  if (identityRequested && /Cheikh\s+Ahmed\s+Tidiane\s+Toure/i.test(text) && !hasCanonicalName) {
    identityFindings.push({ id: 'creator_name_variant', label: 'Variante non canonique du nom du créateur détectée' });
  }

  const requestedDeliverable = /(?:rédige|écris|prépare|crée|conçois|présente|discours|message|plan|proposition)/i.test(prompt);
  const length = text.trim().length;
  const sentenceCount = text.split(/[.!?]+/).filter(part => part.trim()).length;
  const longSentences = text.split(/[.!?]+/).filter(part => part.trim().split(/\s+/).length > 45).length;
  const completeness = requestedDeliverable ? (length >= 240 ? 1 : length >= 100 ? 0.65 : length > 0 ? 0.3 : 0) : (length > 0 ? 1 : 0);
  const clarity = length === 0 ? 0 : Math.max(0, Math.min(1, 1 - (longSentences / Math.max(sentenceCount, 1)) * 0.5));
  const usefulness = length === 0 ? 0 : Math.min(1, (sentenceCount >= 2 ? 0.6 : 0.35) + (/(?:\n[-*•]|\n\d+[.)]|étape|concrètement|par exemple|voici)/i.test(text) ? 0.2 : 0) + (length >= 240 ? 0.2 : 0));
  const accuracyPassed = findings.length === 0 && identityFindings.length === 0;
  const contextFidelityFindings = findings.filter(item => ['unverified_live_research', 'unverified_model_training', 'unsupported_superiority'].includes(item.id));
  const contextFidelityPassed = contextFidelityFindings.length === 0;
  const dimensions = {
    accuracy: { passed: accuracyPassed, score: accuracyPassed ? 1 : 0, findings: [...findings, ...identityFindings] },
    contextFidelity: { passed: contextFidelityPassed, score: contextFidelityPassed ? 1 : 0, findings: contextFidelityFindings },
    completeness: { passed: completeness >= 0.65, score: completeness },
    clarity: { passed: clarity >= 0.5, score: clarity },
    usefulness: { passed: usefulness >= 0.5, score: usefulness }
  };
  return {
    evaluator: 'baye-studio-heuristic-screen-v1',
    contextVersion: context?.version || BAYE_FACTUAL_CONTEXT_VERSION,
    dimensions,
    findings: [...findings, ...identityFindings],
    passedHeuristicChecks: accuracyPassed && dimensions.completeness.passed && dimensions.clarity.passed && dimensions.usefulness.passed,
    scope: 'deterministic_heuristic_screening_not_semantic_verification',
    limitation: 'Un résultat positif ne prouve pas la vérité. Les expressions régulières peuvent manquer des paraphrases, produire des faux positifs ou ne pas comprendre une négation complexe. Une revue humaine et des preuves indépendantes restent nécessaires.'
  };
}
