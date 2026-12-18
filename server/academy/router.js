import express from 'express';
import rateLimit from 'express-rate-limit';
import { getAcademyCatalog } from './catalog.js';
import { validateAcademyRequest, buildAcademyInstruction, buildAcademyReviewInstruction, selectAcademyAnswer } from './engine.js';
import { validateResearchRequest, buildResearchPlan, buildResearchCritique, buildResearchSynthesis } from './research.js';
import { verifyGoldbachExample } from './math-checks.js';
import { evaluateStudioResponse } from '../studio-quality-evaluation.js';



export function boundAcademyContext(value, maximum, label) {
  const text = typeof value === 'string' ? value : '';
  if (text.length <= maximum) return text;
  return text.slice(0, maximum) + '\n[Extrait tronqué pour respecter la limite de contexte GIGUÉK : ' + label + '.]';
}

export function createAcademyCompletion({ callAI, callGiguk, env = process.env }) {
  return async (request) => {
    if (env.BAYE_GIGUK_ENABLED !== 'true') return callAI(request);
    if (typeof callGiguk !== 'function') {
      const error = new Error('Le moteur GIGUÉK de BAYE Academy n’est pas disponible.');
      error.code = 'GIGUK_NOT_CONFIGURED'; error.status = 503; throw error;
    }
    const messages = Array.isArray(request.messages) ? request.messages : [];
    const goal = messages.map((message) =>
      (message.role === 'system' ? 'INSTRUCTIONS' : message.role === 'assistant' ? 'BAYE' : 'APPRENANT') + ': ' + message.content
    ).join('\n\n');
    if (!goal.trim() || goal.length > 20000) {
      const error = new Error('La demande Academy dépasse la limite de contexte GIGUÉK.');
      error.code = 'GIGUK_INVALID_REQUEST'; error.status = 413; throw error;
    }
    const result = await callGiguk({ goal, taskType: 'analysis', outputFormat: 'text', module: 'academy' });
    return { piece: result.output, model: result.engine || result.core || 'GIGUÉK', providerId: 'giguk', journal: result.journal };
  };
}

function sendAcademyError(res, error, fallbackMessage) {
  if (typeof error?.code === 'string' && error.code.startsWith('GIGUK_')) {
    return res.status(Number.isInteger(error.status) ? error.status : 502).json({ code: error.code, error: error.message || fallbackMessage });
  }
  console.error('BAYE Academy error', error);
  return res.status(502).json({ error: fallbackMessage });
}

export function createAcademyRouter({ callAI, callGiguk, env = process.env }) {
  const complete = createAcademyCompletion({ callAI, callGiguk, env });
  const boundedContext = (value, maximum, label) => env.BAYE_GIGUK_ENABLED === 'true' ? boundAcademyContext(value, maximum, label) : value;
  const router = express.Router();
  const academyLimiter = rateLimit({ windowMs: 60_000, max: 8, standardHeaders: true, legacyHeaders: false });

  router.get('/catalog', (_req, res) => res.json(getAcademyCatalog()));

  router.post('/solve', academyLimiter, async (req, res) => {
    const validation = validateAcademyRequest(req.body);
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    const input = validation.value;
    const key = env.AI_API_KEY;
    if (env.BAYE_GIGUK_ENABLED !== 'true' && !key) return res.status(503).json({ error: 'Le moteur IA de BAYE Academy n’est pas configuré.' });
    const endpoint = (env.AI_API_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '') + '/chat/completions';
    const model = env.AI_MODEL || 'gpt-4o-mini';

    try {
      const first = await complete({
        key, endpoint, model,
        messages: [
          { role: 'system', content: buildAcademyInstruction(input) },
          { role: 'user', content: input.prompt }
        ],
        max_tokens: 6500,
        temperature: input.mode === 'research' ? 0.2 : 0.25
      });
      const deterministicCheck = verifyGoldbachExample(input.prompt);
      const reviewed = await complete({
        key, endpoint, model,
        messages: [
          { role: 'system', content: 'Tu effectues une seconde lecture critique. Ce n’est pas une vérification indépendante ni une preuve formelle. Corrige les erreurs sans inventer de preuves.' },
          { role: 'user', content: buildAcademyReviewInstruction(input, boundedContext(first.piece, 5000, 'première réponse'), deterministicCheck) }
        ],
        max_tokens: 6500,
        temperature: 0.1
      });
      const selected = selectAcademyAnswer(first.piece, reviewed.piece);
      if (!selected.result) return res.status(502).json({ error: 'BAYE Academy a reçu deux réponses vides. Réessaie plus tard.' });
      const qualityEvaluation = evaluateStudioResponse({ prompt: input.prompt, output: selected.result });
      return res.json({
        result: selected.result,
        reviewFallbackUsed: selected.reviewFallbackUsed,
        qualityEvaluation,
        subject: input.subject,
        level: input.level,
        program: input.program,
        mode: input.mode,
        language: input.language,
        model: reviewed.model || first.model || model,
        provider: first.providerId || 'primary',
        journal: [first.journal, reviewed.journal].filter(Boolean),
        review: { method: 'same_model_second_pass', independent: false, label: 'Auto-évaluation IA non indépendante' },
        deterministicChecks: deterministicCheck ? [deterministicCheck] : [],
        limitations: [
          'La seconde lecture utilise le même modèle IA : elle peut laisser passer des erreurs.',
          'Le contrôle Goldbach, lorsqu’il est déclenché, vérifie uniquement un entier pair précis et ne démontre pas la conjecture générale.',
          'Les référentiels officiels sénégalais et internationaux doivent être importés et validés séparément.',
          'Les réponses de recherche avancée nécessitant des sources récentes doivent être documentées par des références vérifiables.'
        ]
      });
    } catch (error) {
      return sendAcademyError(res, error, 'BAYE Academy n’a pas pu terminer la réponse. Réessaie plus tard.');
    }
  });


  // BAYE Mathematical Discovery Lab: multi-stage research exploration with adversarial review.
  // The same configured foundation model is used at each stage; this is not independent
  // model consensus and does not constitute formal proof verification.
  const researchLimiter = rateLimit({ windowMs: 60_000, max: 3, standardHeaders: true, legacyHeaders: false });

  router.get('/research/status', (_req, res) => res.json({
    name: 'BAYE Mathematical Discovery Lab',
    version: '1.1.0',
    available: true,
    deterministicChecks: ['bounded_goldbach_instance_up_to_100000'],
    workflow: ['problem_analysis', 'candidate_generation', 'adversarial_critique', 'research_synthesis'],
    foundationModel: env.BAYE_GIGUK_ENABLED === 'true' ? 'GIGUÉK CORE — moteur IA configuré séparément' : 'configured external provider',
    independentModelConsensus: false,
    formalProofVerification: false,
    symbolicComputation: false,
    webLiteratureSearch: false,
    policy: 'Generated approaches are hypotheses until independently verified.'
  }));

  router.post('/research', researchLimiter, async (req, res) => {
    const validation = validateResearchRequest(req.body);
    if (!validation.ok) return res.status(400).json({ error: validation.error });
    const input = validation.value;
    const key = env.AI_API_KEY;
    if (env.BAYE_GIGUK_ENABLED !== 'true' && !key) return res.status(503).json({ error: 'Le moteur IA de recherche BAYE n’est pas configuré.' });
    const endpoint = (env.AI_API_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '') + '/chat/completions';
    const model = env.AI_MODEL || 'gpt-4o-mini';

    try {
      const analysis = await complete({
        key, endpoint, model,
        messages: [
          { role: 'system', content: buildResearchPlan(input) },
          { role: 'user', content: input.problem }
        ],
        max_tokens: 3500,
        temperature: 0.15
      });
      const candidate = await complete({
        key, endpoint, model,
        messages: [
          { role: 'system', content: 'Tu es un mathématicien exploratoire. Propose une ou plusieurs pistes précises, mais marque chaque idée non démontrée comme conjecturale. Ne prétends jamais avoir prouvé un résultat ouvert.' },
          { role: 'user', content: 'Problème :\n' + input.problem + '\nAnalyse préalable :\n' + boundedContext(analysis.piece, 2500, 'analyse préalable') }
        ],
        max_tokens: 4500,
        temperature: 0.25
      });
      const critique = await complete({
        key, endpoint, model,
        messages: [
          { role: 'system', content: 'Tu es un auditeur mathématique contradicteur. Cherche les failles et contre-exemples, pas la confirmation.' },
          { role: 'user', content: buildResearchCritique(input, boundedContext(analysis.piece, 2000, 'analyse préalable'), boundedContext(candidate.piece, 2500, 'piste candidate')) }
        ],
        max_tokens: 3500,
        temperature: 0.1
      });
      const synthesis = await complete({
        key, endpoint, model,
        messages: [
          { role: 'system', content: 'Tu rédiges un rapport de recherche mathématique prudent. Aucune piste ne doit être présentée comme preuve sans vérification formelle.' },
          { role: 'user', content: buildResearchSynthesis({ ...input, problem: boundedContext(input.problem, 8000, 'problème initial') }, boundedContext(analysis.piece, 2000, 'analyse préalable'), boundedContext(candidate.piece, 2500, 'piste candidate'), boundedContext(critique.piece, 2500, 'audit contradictoire')) }
        ],
        max_tokens: 5500,
        temperature: 0.1
      });
      return res.json({
        report: synthesis.piece,
        researchLab: 'BAYE Mathematical Discovery Lab v1',
        workflow: ['problem_analysis', 'candidate_generation', 'adversarial_critique', 'research_synthesis'],
        model: synthesis.model || model,
        provider: synthesis.providerId || 'primary',
        journal: [analysis.journal, candidate.journal, critique.journal, synthesis.journal].filter(Boolean),
        verification: {
          method: 'same_model_multi_stage_adversarial_review',
          independentModelConsensus: false,
          formalProofChecked: false,
          symbolicComputationPerformed: false,
          literatureSearchPerformed: false
        },
        status: 'exploratory_not_a_proof'
      });
    } catch (error) {
      return sendAcademyError(res, error, 'Le laboratoire BAYE n’a pas pu terminer cette exploration. Réessaie plus tard.');
    }
  });

  return router;
}
