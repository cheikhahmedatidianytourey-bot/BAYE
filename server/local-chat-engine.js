// BAYE Local Conversation Router v0.1
// Narrow deterministic intents only. This is not a generative language model.
import { getBayeIdentity } from './baye-core.js';
import { buildMissionPlan } from './independent-core.js';
import { runOwnedRuntime } from './owned-runtime.js';
import { routeBayeDomain } from './ai/domain-router.js';
import { runSafeWorkflow } from './safe-workflow.js';

function lastUserMessage(messages) {
  return [...messages].reverse().find(message => message?.role === 'user')?.content?.trim() || '';
}

const LOCAL_CAPABILITY_META = Object.freeze({
  greeting: { id: 'core.greeting', label: 'accueil local', status: 'handled_locally' },
  identity: { id: 'core.identity', label: 'identité du projet', status: 'handled_locally' },
  calculator: { id: 'core.calculator', label: 'calculatrice', status: 'executed_locally' },
  calculator_rejected: { id: 'core.calculator', label: 'calculatrice', status: 'rejected_safely' },
  text_stats: { id: 'core.text_stats', label: 'statistiques de texte', status: 'executed_locally' },
  mission_plan: { id: 'core.mission_plan', label: 'préparation de plan', status: 'prepared_locally' }
});

function localResult(kind, result, details = {}) {
  const capability = LOCAL_CAPABILITY_META[kind];
  return {
    handled: true,
    result,
    kind,
    ...(capability ? { capability: { ...capability, module: 'BAYE CORE', externalProviderCalled: false } } : {}),
    provider: 'baye-local-core',
    model: 'BAYE Local Conversation Router v0.1',
    generated: false,
    providerIndependent: true,
    verification: {
      passed: true,
      scope: kind === 'calculator' ? 'deterministic arithmetic tool' : 'deterministic local response'
    },
    localExecution: {
      mode: 'deterministic',
      externalProviderCalled: false,
      ...details
    }
  };
}

export function resolveLocalChat(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const prompt = lastUserMessage(messages);
  if (!prompt || prompt.length > 4000) return null;
  const normalized = prompt.toLocaleLowerCase('fr').replace(/[’]/g, "'");

  if (/^(?:bonjour|salut|coucou|bonsoir|hello|hi|hey|salam)(?:\s+baye)?[\s!.?,]*$/iu.test(normalized)) {
    return localResult('greeting', 'Bonjour ! Je suis BAYE. Je peux déjà traiter localement certaines demandes déterministes, comme les calculs simples, les statistiques de texte, l’identité du projet et la préparation de plans. Pour les demandes complexes, un moteur génératif configuré reste nécessaire.');
  }

  if (/(qui a créé|qui est le créateur|qui est le fondateur|qui développe|qui a fondé|who created|who founded)/iu.test(normalized) && /\bbaye\b/iu.test(normalized)) {
    const identity = getBayeIdentity();
    return localResult(
      'identity',
      `BAYE a été créé par ${identity.creator} et développé par ${identity.company}. Sa devise est : « ${identity.tagline} ». Cela identifie le créateur du projet ; l'identité de la personne qui utilise cette session doit, elle, être établie par une authentification.`,
      { identitySource: 'server-owned BAYE identity configuration' }
    );
  }

  const mathMatch = /^(?:calcule(?:r)?|combien font|combien fait|calculate|compute)\s+(.+?)\s*[?!.]*$/iu.exec(prompt);
  if (mathMatch) {
    try {
      const workflow = runSafeWorkflow([{ tool: 'calculator', input: { expression: mathMatch[1].trim() } }]);
      const calculation = workflow.steps[0].output;
      return localResult(
        'calculator',
        `Résultat : ${calculation.result}`,
        { tool: 'calculator', deterministicCheck: workflow.verification.passed, workflowReceipt: workflow.steps[0].receipt, verificationScope: workflow.verification.scope }
      );
    } catch {
      return localResult('calculator_rejected', 'Je n’ai pas exécuté ce calcul : l’expression dépasse les opérations arithmétiques locales autorisées ou son format est invalide. Reformule avec des nombres et les opérateurs +, -, *, / ou des parenthèses.');
    }
  }

  const statsMatch = /^(?:compte|calcul(?:e)?|donne)\s+(?:(?:le\s+nombre\s+de|les?|de)\s+)?(mots|caract[eè]res|lignes)\s+(?:dans|de|du\s+texte)\s*[:：]\s*([\s\S]+)$/iu.exec(prompt);
  if (statsMatch) {
    const text = statsMatch[2];
    const workflow = runSafeWorkflow([{ tool: 'text_stats', input: { text } }]);
    const stats = workflow.steps[0].output;
    const value = statsMatch[1].toLocaleLowerCase('fr');
    const count = value.startsWith('mot') ? stats.words : value.startsWith('ligne') ? stats.lines : stats.characters;
    return localResult('text_stats', `Le texte contient ${count} ${value}.`, { tool: 'text_stats', statistics: stats, deterministicCheck: workflow.verification.passed, workflowReceipt: workflow.steps[0].receipt, verificationScope: workflow.verification.scope });
  }

  if (/^(?:planifie|fais(?:-moi)?\s+un\s+plan|prépare\s+un\s+plan|prepare\s+un\s+plan|organise\s+les\s+étapes|organise\s+les\s+etapes)\b/iu.test(prompt)) {
    const mission = prompt.replace(/^(?:planifie|fais(?:-moi)?\s+un\s+plan|prépare\s+un\s+plan|prepare\s+un\s+plan|organise\s+les\s+étapes|organise\s+les\s+etapes)\s*/iu, '').trim();
    if (!mission) return null;
    const plan = buildMissionPlan(mission);
    const owned = runOwnedRuntime(mission);
    const domainRoute = routeBayeDomain('Plan', mission);
    const steps = plan.steps.map(step => `${step.id}. ${step.action}`).join('\n');
    return localResult(
      'mission_plan',
      `Voici un premier plan déterministe pour : ${mission}\n\nDomaine BAYE : ${domainRoute.label} (${domainRoute.confidence}).\nOrientation : ${owned.response.guidance}\n\n${steps}\n\nÀ savoir : ce plan est une préparation locale. Il n'exécute pas les tâches et ne vérifie pas leur résultat.`,
      { domain: domainRoute.domain, domainRoute, planVersion: plan.version, ownedRuntime: owned.runtime, executionPerformed: false }
    );
  }

  return null;
}

export function buildProviderUnavailableReply(errorCode = 'AI_PROVIDER_UNAVAILABLE') {
  const code = typeof errorCode === 'string' ? errorCode : 'AI_PROVIDER_UNAVAILABLE';
  return {
    handled: true,
    result: 'Je peux continuer à échanger, mais je ne peux pas traiter cette demande complexe sans moteur génératif disponible. Le service externe est actuellement indisponible ou limité. Je n’ai pas simulé de réponse. Le noyau local reste disponible pour les calculs arithmétiques simples, les statistiques de texte, l’identité du projet BAYE et la préparation de plans déterministes. Ton message n’est pas perdu dans cette réponse ; tu peux réessayer plus tard pour la demande qui nécessite un modèle génératif.',
    kind: 'provider_unavailable_fallback',
    provider: 'baye-local-core',
    model: 'BAYE Local Conversation Router v0.1',
    generated: false,
    providerIndependent: true,
    fallback: true,
    errorCode: code,
    verification: { passed: true, scope: 'transparent capability and availability notice' },
    localExecution: { mode: 'deterministic_fallback', externalProviderCalled: false }
  };
}
