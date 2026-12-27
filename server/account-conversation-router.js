import express from 'express';

export function createAccountConversationRouter({ store, authenticateAccount } = {}) {
  if (typeof authenticateAccount !== 'function') throw new TypeError('Account authentication middleware required.');
  const router = express.Router();
  router.use(authenticateAccount);

  function unavailable(res) {
    return res.status(503).json({ error: 'Le stockage sécurisé des conversations n’est pas configuré.' });
  }

  router.get('/', async (req, res) => {
    if (!store) return unavailable(res);
    const raw = req.query.limit;
    const limit = raw === undefined ? 30 : (/^\d+$/.test(String(raw)) ? Number(raw) : NaN);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) return res.status(400).json({ error: 'Limite invalide.' });
    try { return res.json({ conversations: await store.list(req.bayeAccount.id, limit) }); }
    catch { return res.status(503).json({ error: 'Liste des conversations indisponible.' }); }
  });

  router.post('/', async (req, res) => {
    if (!store) return unavailable(res);
    try {
      const conversation = await store.create(req.bayeAccount.id, { module: req.body?.module });
      return res.status(201).json({ conversation });
    } catch (error) {
      return res.status(error.status || 503).json({ error: error.status ? error.message : 'Création de conversation indisponible.' });
    }
  });

  router.get('/:id', async (req, res) => {
    if (!store) return unavailable(res);
    const rawLimit = req.query.limit;
    const rawBefore = req.query.before;
    const limit = rawLimit === undefined ? 16 : (/^\\d+$/.test(String(rawLimit)) ? Number(rawLimit) : NaN);
    const before = rawBefore === undefined ? null : (/^\\d+$/.test(String(rawBefore)) ? Number(rawBefore) : NaN);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50
        || (before !== null && (!Number.isSafeInteger(before) || before < 1))) {
      return res.status(400).json({ error: 'Pagination invalide.' });
    }
    try {
      const conversation = await store.get(req.bayeAccount.id, req.params.id, { limit, before });
      return conversation ? res.json({ conversation }) : res.status(404).json({ error: 'Conversation introuvable.' });
    } catch (error) {
      return res.status(error.status || 503).json({ error: error.status ? error.message : 'Lecture de conversation indisponible.' });
    }
  });

  router.post('/:id/messages', async (req, res) => {
    if (!store) return unavailable(res);
    try {
      const conversation = await store.append(req.bayeAccount.id, req.params.id, req.body?.messages);
      return conversation ? res.json({ conversation }) : res.status(404).json({ error: 'Conversation introuvable.' });
    } catch (error) {
      return res.status(error.status || 503).json({ error: error.status ? error.message : 'Enregistrement des messages indisponible.' });
    }
  });

  router.delete('/:id', async (req, res) => {
    if (!store) return unavailable(res);
    try {
      const deleted = await store.remove(req.bayeAccount.id, req.params.id);
      return deleted ? res.json({ deleted: true }) : res.status(404).json({ error: 'Conversation introuvable.' });
    } catch { return res.status(503).json({ error: 'Suppression de conversation indisponible.' }); }
  });

  return router;
}
