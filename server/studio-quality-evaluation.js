/**
 * Deterministic Studio output screening.
 * Heuristic only: it does not establish truth or perform semantic verification.
 */
import { BAYE_FACTUAL_CONTEXT, BAYE_FACTUAL_CONTEXT_VERSION } from './baye-factual-context.js';
import { hasReviewedEvidence, STUDIO_EVIDENCE_REGISTRY_VERSION } from './studio-evidence-registry.js';

const CLAIM_PATTERNS = [
  { id: 'unsupported_metric', label: 'Chiffre ou métrique non étayé', pattern: /\b\d+(?:[.,]\d+)?\s?%|\b(?:réduction|augmentation|hausse|baisse|amélioration|gain)\s+de\s+\d+/giu, evidenceKey: 'performance_metrics' },
  { id: 'unsupported_certification', label: 'Certification ou conformité non étayée', pattern: /\b(?:certifi(?:é|ée|cation)|ISO\s?27001|SOC\s?2|conforme\s+(?:au|à la|aux)|certification\s+GDPR|RGPD)\b/giu, evidenceKey: 'certifications' },
  { id: 'unsupported_customer', label: 'Client ou référence client non étayé', pattern: /\b(?:nos\s+clients|client(?:s)?\s+(?:comme|tels que)|adopté\s+par|utilisé\s+par|trusted\s+by|customers?\s+such\s+as)\b/giu, evidenceKey: 'named_customers' },
  { id: 'unsupported_partnership', label: 'Partenariat non étayé', pattern: /\b(?:partenariat(?:s)?|partenaire(?:s)?\s+(?:officiel|stratégique)|en\s+collaboration\s+avec|official\s+partner(?:ship)?|in\s+partnership\s+with)\b/giu, evidenceKey: 'partnerships' },
  { id: 'unsupported_impact', label: 'Résultat ou impact mesuré non étayé', pattern: /\b(?:a\s+permis\s+de|a\s+généré|a\s+augmenté|a\s+réduit|impact\s+(?:mesuré|de)|milliers\s+de\s+personnes|increased\s+by|reduced\s+by|measurable\s+impact)/giu, evidenceKey: 'measured_impact' },
  { id: 'unsupported_prediction', label: 'Capacité prédictive non étayée', pattern: /\b(?:prédictif(?:s)?|prédictive(?:s)?|prédiction(?:s)?|prévision(?:s)?\s+automatique(?:s)?|predictive\s+(?:analytics|model(?:s)?|capabilit(?:y|ies)))\b/giu, evidenceKey: 'predictive_capabilities' },
  { id: 'unverified_live_research', label: 'Recherche en direct présentée comme disponible sans preuve', pattern: /\b(?:baye\s+)?(?:propose|offre|dispose de|intègre|permet|effectue|réalise|provides?|offers?)\b.{0,100}\b(?:recherche\s+(?:web|en direct)|navigation web|live web research|web browsing)\b|\b(?:recherche web|recherche en direct|live web research|web browsing)\b.{0,70}\b(?:disponible|opérationnelle|intégrée|available|enabled)\b/giu, evidenceKey: 'live_research' },
  { id: 'unverified_model_training', label: 'Entraînement d’un modèle de fondation attribué à WEMAD sans preuve', pattern: /\b(?:modèle de fondation|foundation model|large language model|LLM)\b.{0,100}\b(?:entraîné|développé|créé|trained|built)\b.{0,60}\bWEMAD\b|\bWEMAD\b.{0,60}\b(?:a entraîné|entraîne|trained|trains)\b.{0,60}\b(?:modèle|model)\b/giu, evidenceKey: 'independent_model_training' },
  { id: 'unsupported_superiority', label: 'Supériorité comparative non démontrée', pattern: /\b(?:baye\s+(?:est|devient|surpasse)|baye\s+is)\b.{0,80}\b(?:plus puissant|meilleur|supérieur|numéro un|leader mondial|best|better|more powerful|world leader)\b/giu, evidenceKey: 'comparative_benchmarks' }
];

const EXPLICIT_NEGATION = /\b(?:aucun(?:e)?|ne\s+(?:possède|dispose|propose|fournit|garantit|revendique|démontre|présente)\s+pas|n['’]est\s+pas|n['’]a\s+pas|pas\s+de|non\s+(?:vérifié|démontré|établi|confirmé|étayé)|sans\s+(?:preuve|justification)|not\s+(?:verified|proven|established|supported|certified)|no\s+(?:evidence|proof|verified))\b/iu;

function isExplicitlyDisclaimed(text, startIndex) {
  const sentenceStart = Math.max(
    text.lastIndexOf('.', startIndex - 1),
    text.lastIndexOf('!', startIndex - 1),
    text.lastIndexOf('?', startIndex - 1),
    text.lastIndexOf('\n', startIndex - 1)
  ) + 1;
  const sentencePrefix = text.slice(sentenceStart, startIndex);
  const clauseBreaks = [...sentencePrefix.matchAll(/[,;:]|\b(?:mais|toutefois|cependant|but|however)\b/giu)];
  const clauseStart = clauseBreaks.length
    ? sentenceStart + clauseBreaks[clauseBreaks.length - 1].index + clauseBreaks[clauseBreaks.length - 1][0].length
    : sentenceStart;
  return EXPLICIT_NEGATION.test(text.slice(clauseStart, startIndex));
}

function findUnsupportedClaims(output) {
  const findings = [];
  for (const rule of CLAIM_PATTERNS) {
    if (hasReviewedEvidence(rule.evidenceKey)) continue;
    rule.pattern.lastIndex = 0;
    for (const match of output.matchAll(rule.pattern)) {
      if (isExplicitlyDisclaimed(output, match.index)) continue;
      const sentenceStart = Math.max(output.lastIndexOf('.', match.index), output.lastIndexOf('!', match.index), output.lastIndexOf('?', match.index)) + 1;
      const sentenceEndCandidates = ['.', '!', '?'].map(mark => output.indexOf(mark, match.index)).filter(index => index >= 0);
      const sentenceEnd = sentenceEndCandidates.length ? Math.min(...sentenceEndCandidates) + 1 : output.length;
      const sentence = output.slice(sentenceStart, sentenceEnd).trim();
      findings.push({
        id: rule.id,
        label: rule.label,
        excerpt: sentence.slice(0, 180),
        occurrence: match[0].slice(0, 100)
      });
    }
  }
  return findings;
}

export function evaluateStudioResponse({ prompt = '', output = '', context = BAYE_FACTUAL_CONTEXT } = {}) {
  const text = typeof output === 'string' ? output : '';
  // Caller-provided context is descriptive input only. It cannot approve evidence
  // or replace BAYE's owner-confirmed canonical identity.
  const findings = findUnsupportedClaims(text);
  const identityRequested = /(?:qui\s+(?:a\s+)?créé|fondateur|créateur|identité|nom\s+du\s+créateur|who\s+(?:created|founded))/iu.test(prompt);
  const canonicalName = BAYE_FACTUAL_CONTEXT.identity.creatorDisplayName;
  const hasCanonicalName = text.includes(canonicalName);
  const hasCompany = text.includes(BAYE_FACTUAL_CONTEXT.identity.company);
  const identityFindings = [];
  if (identityRequested && !hasCanonicalName) identityFindings.push({ id: 'creator_name_missing', label: 'Nom officiel du créateur absent ou altéré' });
  if (identityRequested && !hasCompany) identityFindings.push({ id: 'company_name_missing', label: 'Nom officiel de l’entreprise absent' });
  if (identityRequested && /Cheikh\s+Ahmed\s+Tidiane\s+Toure/iu.test(text) && !hasCanonicalName) {
    identityFindings.push({ id: 'creator_name_variant', label: 'Variante non canonique du nom du créateur détectée' });
  }

  const requestedDeliverable = /(?:rédige|écris|prépare|crée|conçois|présente|discours|message|plan|proposition)/iu.test(prompt);
  const length = text.trim().length;
  const sentenceCount = text.split(/[.!?]+/).filter(part => part.trim()).length;
  const longSentences = text.split(/[.!?]+/).filter(part => part.trim().split(/\s+/).length > 45).length;
  const completeness = requestedDeliverable ? (length >= 240 ? 1 : length >= 100 ? 0.65 : length > 0 ? 0.3 : 0) : (length > 0 ? 1 : 0);
  const clarity = length === 0 ? 0 : Math.max(0, Math.min(1, 1 - (longSentences / Math.max(sentenceCount, 1)) * 0.5));
  const usefulness = length === 0 ? 0 : Math.min(1, (sentenceCount >= 2 ? 0.6 : 0.35) + (/(?:\n[-*•]|\n\d+[.)]|étape|concrètement|par exemple|voici)/iu.test(text) ? 0.2 : 0) + (length >= 240 ? 0.2 : 0));
  const accuracyPassed = findings.length === 0 && identityFindings.length === 0;
  const contextFidelityFindings = [...findings, ...identityFindings];
  const dimensions = {
    accuracy: { passed: accuracyPassed, score: accuracyPassed ? 1 : 0, findings: [...findings, ...identityFindings] },
    contextFidelity: { passed: contextFidelityFindings.length === 0, score: contextFidelityFindings.length === 0 ? 1 : 0, findings: contextFidelityFindings },
    completeness: { passed: completeness >= 0.65, score: completeness },
    clarity: { passed: clarity >= 0.5, score: clarity },
    usefulness: { passed: usefulness >= 0.5, score: usefulness }
  };
  return {
    evaluator: 'baye-studio-heuristic-screen-v1.3',
    contextVersion: BAYE_FACTUAL_CONTEXT_VERSION,
    evidenceRegistryVersion: STUDIO_EVIDENCE_REGISTRY_VERSION,
    dimensions,
    findings: [...findings, ...identityFindings],
    passedHeuristicChecks: accuracyPassed && dimensions.completeness.passed && dimensions.clarity.passed && dimensions.usefulness.passed,
    publishable: accuracyPassed && dimensions.completeness.passed && dimensions.clarity.passed && dimensions.usefulness.passed,
    decision: accuracyPassed && dimensions.completeness.passed && dimensions.clarity.passed && dimensions.usefulness.passed ? 'allow' : 'block',
    scope: 'deterministic_heuristic_screening_not_semantic_verification',
    limitation: 'Un résultat positif ne prouve pas la vérité. Les règles couvrent des formulations connues, pas toutes les paraphrases. Les négations sont limitées à une même phrase et une même proposition heuristique; cela ne constitue pas une analyse sémantique. Les preuves acceptées doivent figurer dans le registre de code examiné; ce registre initial est vide et ne réalise pas une authentification runtime des sources. Le contexte fourni par l’appelant ne peut jamais autoriser une affirmation.'
  };
}


/** A heuristic pass is a publication gate, not proof of semantic truth. */
export function isStudioResponsePublishable(evaluation, { accuracyOnly = false } = {}) {
  if (evaluation?.evaluator !== 'baye-studio-heuristic-screen-v1.3') return false;
  if (accuracyOnly) {
    return evaluation?.dimensions?.accuracy?.passed === true
      && evaluation?.dimensions?.contextFidelity?.passed === true;
  }
  return evaluation?.decision === 'allow'
    && evaluation?.publishable === true
    && evaluation?.passedHeuristicChecks === true;
}
