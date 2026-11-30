# G63-B — Audit des points d'intégration Studio

**Base auditée :** `main` (snapshot consulté lors de l'audit)  
**Portée :** audit statique des chemins Studio/Conversation et de l'évaluation existante. Aucun appel fournisseur, test fonctionnel ni déploiement n'a été effectué dans ce lot.

## Constat vérifié dans le code

### 1. Parcours de génération
- `src/App.jsx` envoie Studio et Conversation à `POST /api/generate` sur le Gateway.
- La route se trouve dans `server/index.js`, et valide le prompt, la clé fournisseur, puis appelle `callAI` avec `buildDomainSystemPrompt` et `buildStudioInstruction`.
- La route assemble jusqu'à trois fragments lorsque le fournisseur signale une sortie tronquée (`finishReason === 'length'`).
- Elle vérifie ensuite la structure de la sortie via `verifyTextOutput`, puis appelle `evaluateStudioResponse`.
- La réponse API inclut déjà `qualityEvaluation`, en plus de `result`, du modèle/fournisseur, de la route de domaine et de la vérification structurelle.

### 2. Évaluateur actuel
- `server/studio-quality-evaluation.js` fournit `evaluateStudioResponse`, version de l'évaluateur `baye-studio-heuristic-screen-v1.1`.
- Les dimensions actuellement renvoyées sont accuracy, contextFidelity, completeness, clarity et usefulness.
- L'évaluation repose sur règles/expressions régulières, heuristiques de longueur, phrases et structure; elle ne réalise pas de vérification sémantique indépendante.
- La limite est explicitement documentée dans la réponse de l'évaluateur.

### 3. Écart produit/runtime
- Le frontend `src/App.jsx` récupère `d.result` et l'affiche, mais l'extrait audité du parcours Studio ne consomme pas/affiche pas `d.qualityEvaluation`.
- Le backend fournit donc une évaluation heuristique dans la réponse API, mais le parcours visible n'exploite pas encore un feedback d'évaluation.
- L'évaluateur actuel ne commande pas de révision de réponse et n'est pas une boucle d'amélioration.
- L'audit n'a pas exécuté d'appel réel pour vérifier le comportement déployé.

## Points d'insertion proposés pour G63-B/C

1. **Contrat/API:** conserver le format `qualityEvaluation`, lui ajouter un contrat versionné et des rapports reproductibles, sans annoncer l'évaluation comme preuve de vérité.
2. **Tests isolés:** tester directement les évaluateurs avec un corpus statique versionné et sans fournisseur externe.
3. **Frontend Studio:** afficher un résumé prudent de l'évaluation uniquement si elle existe et est valide; éviter d'afficher un score heuristique comme garantie de qualité.
4. **Révision bornée (lot ultérieur):** si elle est implémentée, définir un budget explicite, un maximum d'une révision initiale, des critères d'arrêt et tests mocks; aucune boucle récursive, aucun appel payant supplémentaire non autorisé.
5. **Regressions:** tests unitaires/route mocks, puis mesures sur corpus avec rapports par dimension et comparaison version-à-version.

## Risques et limites
- Les heuristiques peuvent produire des faux positifs/négatifs et ne jugent pas de façon robuste la logique, la factualité ou la pertinence sémantique.
- Les dimensions de score actuelles ne sont pas calibrées par benchmark externe.
- Un affichage UI de score peut induire en erreur si son scope/limitation est omis.
- Le corpus, le protocole de scoring et la révision bornée restent à construire et valider.
- Cet audit statique ne constitue ni un test end-to-end, ni une mesure de performance, ni une preuve de disponibilité du service.

## Conclusion / lot suivant
Le point d'insertion est identifié: la route `POST /api/generate` (Gateway) appelle déjà l'évaluateur après la validation structurelle; `src/App.jsx` doit être audité/évolué pour exploiter le retour sans le surinterpréter. Le prochain lot doit produire le corpus versionné, le contrat de rapport, et les tests déterministes avant de toucher à la génération/révision runtime.
