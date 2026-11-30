# G64-A — Audit architectural de départ

**État de l'audit :** cartographie statique partielle, basée sur les fichiers consultés de `main` (référence `579f9dd35c1f4ddfd26808cb95f0ecd8500b0c62`). Cet audit ne prétend pas décrire les fichiers non inspectés ni l'état déployé.

## Structure constatée

- **Frontend React/Vite :** `src/App.jsx` porte le shell et plusieurs parcours. Il déclare notamment la navigation, le Studio, le chat et Motion, et importe Academy, AppBuilder, Agent et Conversation.
- **Modules UI :** `src/Academy.jsx`, `src/AppBuilder.jsx`, `src/Agent.jsx` et `src/Conversation.jsx` sont des composants/modules distincts, mais les frontières et la navigation ne sont pas encore documentées par un registre de modules central dans les fichiers inspectés.
- **API/Gateway :** `server/index.js` configure Express, headers de sécurité, CORS, limites de requêtes et routeurs/logiciels métier. Il importe des composants du Core, runtime, workflow, mémoire, recherche pédagogique, adapter fournisseur, media, vérification, builder et contrat chat.
- **Core :** `server/baye-core.js` définit l'identité et les règles de réponse; ce fichier décrit une couche logicielle d'orchestration, pas un modèle de fondation entraîné par WEMAD.
- **Mission :** `server/mission-engine.js` contient schéma, états, transitions et validation des missions/tâches. L'extrait inspecté documente explicitement une phase sans persistance intégrée dans ce fichier.
- **Qualité Studio :** `server/studio-quality-evaluation.js` fournit un screening déterministe/heuristique, non une validation sémantique.
- **Runtime/provider :** `server/index.js` importe un adapter de complétion et un adapter média. La présence de ces interfaces n'établit pas une autonomie des modèles ou une substituabilité complète.
- **Builder :** `src/AppBuilder.jsx` appelle les endpoints de génération de manifestes et de prévalidation; le texte d'interface précise qu'aucun code n'est exécuté lors de ces étapes.
- **Academy :** le module UI utilise les endpoints de résolution pédagogique et recherche.
- **Configuration :** `package.json` expose les scripts Vite, Node et tests `node --test`; `vite.config.js` configure React pour Vite.

## Risques et limites de l'observation

- Le shell et plusieurs parcours se trouvent concentrés dans `src/App.jsx`, avec risque de couplage et d'accroissement du fichier.
- Les composants modules sont séparés par fichier, mais leur contrat, leurs responsabilités, leur état et leurs tests de frontières doivent être systématiquement documentés.
- L'examen statique de fichiers ne prouve ni l'exécution complète, ni les performances, ni l'état du déploiement, ni les tests en navigateur/mobile.
- Le statut de persistance et de migration doit être audité séparément en parcourant l'ensemble des implémentations et configurations.
- Les adaptateurs de fournisseurs actuels ne démontrent pas la capacité de fonctionner sans fournisseur externe.
- L'interface futuriste ne doit pas compromettre l'accessibilité, la vitesse, le responsive mobile ou la stabilité.

## Architecture cible progressive (proposition)

1. **Experience/Shell :** navigation, design tokens, responsive, accessibilité, notifications, états de chargement/erreur.
2. **Modules :** Studio, Chat, Agent, Academy, Motion, Builder, Outils et Profil; chacun avec point d'entrée, contrat de données et tests de frontière.
3. **Gateway :** routeurs par domaine, contrats API versionnés, validations, authentification/permissions, limites et erreurs normalisées.
4. **Core :** orchestration, registre de capacités, missions, vérification et mémoire via interfaces explicites.
5. **Runtime :** interfaces de modèle et médias, gestion des erreurs, coûts/quotas, et stratégie de remplacement; autonomie graduelle évaluée par preuves.
6. **Data :** modèles, migration, persistance, sauvegarde/récupération, séparation des données et politique de conservation.
7. **Trust/observability :** journaux structurés sans secrets, métriques, audit, permissions minimales et tests de sécurité.

## Étapes suivantes

- G64-B : inventaire des modules, routeurs et responsabilités, avec cartographie des flux et dépendances.
- G64-C : contrats et conventions de module/API, tests d'architecture.
- G64-D : shell/UI futuriste et responsive par petites migrations, tests visuels.
- G64-E : architecture Core/runtime/data et trajectoire d'autonomie, auditée et testable.

Pas de fusion, déploiement, secrets ou actions externes dans cet audit.
