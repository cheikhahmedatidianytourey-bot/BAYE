# G62 — Audit architectural et architecture cible de BAYE

- **Statut :** audit documentaire initial, basé sur le code de `main` au commit `579f9dd35c1f4ddfd26808cb95f0ecd8500b0c62`.
- **Périmètre :** lecture du dépôt GitHub uniquement. Aucun test n'a été exécuté ici, aucun service Render n'a été interrogé et aucune configuration n'a été modifiée.
- **Règle de lecture :** la présence d'un fichier ou d'une route prouve une présence dans le code, pas une disponibilité en production.

## 1. Résumé exécutif

BAYE possède déjà une base logicielle structurée autour d'un frontend React/Vite, d'un backend Node.js/Express, d'un noyau d'orchestration, de modules métier et d'adaptateurs de fournisseurs. Ce n'est pas encore une architecture distribuée autonome : plusieurs composants sont locaux au processus, les générations de texte et de médias restent liées à des fournisseurs externes, et le noyau indépendant est déterministe plutôt qu'un modèle neuronal entraîné.

**Conclusion :** faire évoluer l'existant par frontières de modules et contrats stables. Ne pas entreprendre de réécriture générale. Priorité immédiate à l'observabilité des capacités, aux contrats d'interface, à la persistance et à la séparation des responsabilités.

## 2. Cartographie vérifiée dans le dépôt

### 2.1 Expérience et frontend

- Application React avec Vite ; entrée `src/main.jsx`, interface principale `src/App.jsx`.
- Composants repérés : `src/Agent.jsx`, `src/Conversation.jsx`, `src/Academy.jsx`, `src/AppBuilder.jsx`.
- Feuille de style principale : `src/style.css`.
- Le composant Academy appelle directement l'URL publique du Gateway pour ses routes de résolution et de recherche. Ce couplage frontend vers une URL d'environnement doit être centralisé dans une configuration d'API.
- Le style actuel utilise une identité sombre avec accent menthe/vert et un glyphe de marque dessiné en CSS. Le logo WEMAD officiel et l'identité bleue/or ne sont pas établis par les fichiers examinés. La refonte de marque reste hors de ce lot.

### 2.2 Gateway et orchestration

- `server/index.js` est le point d'entrée Express et centralise actuellement une part importante du câblage HTTP, des limites de débit, de la sécurité de base et des routes des modules.
- Routes observées dans le début du fichier : santé, audit opérationnel, noyau indépendant, outils déterministes, workflow et mémoire ; le même serveur importe aussi Academy, routage IA, médias, Studio et Builder.
- `server/baye-core.js` porte la doctrine et les règles de réponse. Son commentaire précise qu'il s'agit d'une couche d'orchestration logicielle, pas d'un modèle fondamental entraîné.
- `server/mission-engine.js` définit un schéma, une machine à états, des tâches, checkpoints et transitions. Son statut Phase A déclare explicitement que la persistance n'est pas implémentée dans ce moteur.

### 2.3 Intelligence, modèles et médias

- `server/independent-core.js` fournit un routeur lexical et une planification déterministe. Les états de modules indiquent verification=scaffold, memory=foundation, model_runtime=foundation et tool_execution=limited_safe_tools.
- `server/owned-runtime.js` compose une réponse déterministe, indique `generated:false` et ne réalise aucune action externe.
- `server/ai/provider-adapter.js` est l'abstraction de fournisseur texte. La documentation d'architecture indique un fournisseur principal et un fournisseur de secours facultatif compatibles Chat Completions.
- `server/ai/media-adapter.js` porte l'adaptateur média. La documentation indique une dépendance image Cloudflare Workers AI et vidéo fal.ai/Kling ; la disponibilité réelle dépend de la configuration et du fournisseur.
- Le routeur de domaines est lexical : il oriente une demande mais ne prouve pas l'expertise du modèle ni une compréhension sémantique fiable.

### 2.4 Vérification, mémoire et exécution

- `server/verification-layer.js` effectue des contrôles de structure, de contenu non vide, de taille et d'octets nuls. Son propre contrat précise qu'il ne prouve ni exactitude factuelle ni validité des sources.
- `server/studio-quality-evaluation.js` ajoute un filtrage heuristique des réponses Studio ; il ne constitue pas une vérification sémantique indépendante.
- `server/memory-engine.js` stocke un tableau JSON dans un fichier, avec écriture atomique et file de mutations locale au processus. Son statut expose `multiInstanceSafe:false` et précise que la durabilité dépend du disque persistant.
- `server/safe-workflow.js` exécute séquentiellement au maximum cinq étapes sur une liste d'outils autorisés, avec reçus SHA-256. Les outils actuels sont déterministes et sans effets externes.
- `server/tool-execution.js` expose une calculatrice limitée et des statistiques textuelles.
- `server/operational-audit.js` donne des indicateurs de configuration, mais son propre avertissement dit qu'il ne prouve pas la disponibilité en direct, la sécurité ou la durabilité du montage disque.

### 2.5 Construction logicielle

- `server/app-builder.js` valide les prompts et analyse un manifeste de fichiers.
- `server/project-build-test-api.js`, `server/project-build-test-runner.js` et `server/render-sandbox-adapter.js` indiquent des éléments de prévalidation et d'adaptateur sandbox.
- Le composant Builder affiche explicitement que son parcours actuel valide la structure, sans installation, compilation ou exécution ; il indique également que l'adaptateur sandbox n'est pas activé ni relié à cette route.
- Ne pas présenter le Builder comme un environnement d'exécution complet tant qu'un parcours d'exécution isolé n'a pas été activé et testé.

### 2.6 Infrastructure et dépendances

- `package.json` déclare Node.js 24.x, React 18, Vite 6, Express 4 et le client PostgreSQL `pg`.
- La présence de `pg` ou d'un fichier SQL ne prouve pas que toutes les données applicatives utilisent PostgreSQL.
- Le dépôt contient `server/migrations/027_persistent_usage.sql`, mais aucun fichier `render.yaml` n'a été trouvé à la racine lors de cette lecture. Les paramètres de déploiement réels doivent être vérifiés dans Render séparément.
- La documentation existante avertit que rate limiting, mémoire fichier et historique SENTINEL sont locaux au processus ; le déploiement multi-instance exige un stockage partagé et une coordination distribuée.

## 3. Classification des capacités

| Domaine | État justifié par le code lu | Ce que cela ne prouve pas |
|---|---|---|
| Frontend React/Vite | Présent dans le dépôt | Qualité UX réelle, compatibilité de tous les appareils ou état de production |
| Gateway Express | Présent dans le dépôt | Disponibilité continue ou sécurité complète en production |
| Orchestration BAYE Core | Couche logicielle présente | Modèle neuronal propriétaire |
| Noyau indépendant | Fondation déterministe | Intelligence générative autonome |
| Fournisseur texte | Adaptateur présent, configuration externe | Disponibilité du fournisseur ou qualité comparative |
| Image/vidéo | Adaptateurs présents et dépendances documentées | Génération en production au moment de l'audit |
| Mémoire | Fondation fichier avec protection et écriture atomique | Haute disponibilité, multi-instance ou durabilité sans disque vérifié |
| Vérification | Contrôles structurels et heuristiques | Vérification factuelle, preuve formelle ou validation sémantique indépendante |
| Mission Engine | Schéma et machine à états Phase A | Persistance et exécution durable des missions |
| Outils | Deux outils déterministes allowlistés | Agent général pouvant agir librement sur le web ou des comptes |
| Academy | Routes et interface présentes | Exactitude pédagogique garantie ou recherche scientifique en direct |
| Builder | Manifeste et prévalidation présents | Build/exécution réelle via sandbox dans le parcours affiché |
| Paiements | Indicateurs de non-validation dans l'audit | Paiements réels opérationnels |

Les tests du dépôt peuvent établir des contrats unitaires ou d'intégration simulée ; ils ne remplacent pas les tests sur les services réellement déployés.

## 4. Architecture cible proposée

La cible est une architecture modulaire à déploiement progressif. Les couches sont des frontières logiques : elles ne nécessitent pas immédiatement sept microservices séparés.

```mermaid
flowchart TB
  U[Utilisateur / Web / Mobile] --> UX[Experience Layer]
  UX --> API[API Gateway / BFF]
  API --> IAM[Identity & Access]
  API --> ORCH[Mission Orchestrator]
  ORCH --> INT[Intelligence Core]
  ORCH --> EXEC[Policy & Tool Execution]
  INT --> MODEL[Model Runtime Adapters]
  INT --> KNOW[Knowledge & Retrieval]
  ORCH --> MEM[Mission State & Memory]
  EXEC --> TOOLS[Approved Tool Connectors]
  MODEL --> EXT[External Models - replaceable]
  MODEL --> OWN[Owned Models - future]
  ORCH --> MEDIA[Media Pipeline]
  MEDIA --> MEXT[External Media Providers - replaceable]
  MEDIA --> MOWN[Owned Media Runtime - future]
  API --> DATA[Data & Storage Layer]
  ORCH --> OBS[Audit / Metrics / Traces]
  EXEC --> TRUST[Trust, Safety & Approval]
  DATA --> DB[(Database / Object Storage)]
```

### Responsabilités et contrats

1. **Experience Layer** — React, mobile-first, composants visuels, accessibilité. Aucune clé fournisseur ni logique métier critique dans le navigateur.
2. **API Gateway / BFF** — authentification, validation d'entrée, versionnage des API, quotas, réponses normalisées et routage vers les modules.
3. **Intelligence Core** — compréhension, sélection de domaine, planification, orchestration de modèles et composition des résultats. Distinguer les fonctions déterministes des fonctions génératives.
4. **Mission Orchestrator** — machine à états persistante, tâches, dépendances, checkpoints, reprise, annulation, idempotence et approbations.
5. **Knowledge & Memory** — mémoire utilisateur isolée par propriétaire, base documentaire, indexation et recherche avec provenance, politique de conservation et export.
6. **Model & Media Runtime** — interfaces stables pour texte, image, vidéo et audio ; adaptateurs interchangeables ; suivi de coûts, délais, erreurs et identifiants de tâches.
7. **Data & Infrastructure** — PostgreSQL pour les données transactionnelles, stockage objet pour les médias, file de travaux pour les tâches longues, sauvegardes et restauration vérifiées.
8. **Trust & Observability** — permissions, secrets, audit, métriques, traces, limites d'abus, approbations et tests adversariaux.

### Contrats internes recommandés

- `ModelAdapter.generate(input, policy) -> { output, provider, model, usage, requestId }`
- `MediaAdapter.submit(input, policy) -> { jobId, status }` puis `MediaAdapter.getStatus(jobId) -> { status, assetRef, error }`
- `MissionRepository` : création, transition atomique, checkpoint, reprise et historique d'audit.
- `MemoryRepository` : opérations avec tenant/owner obligatoire, limites de taille, chiffrement et rétention.
- `ToolExecutor.execute(toolId, input, authorization) -> { result, receipt, auditRef }`
- Tous les contrats doivent retourner des erreurs normalisées et des statuts explicites ; aucune réussite ne doit être inférée d'une simple acceptation de requête.

## 5. Écarts et risques prioritaires

| Priorité | Écart / risque | Conséquence | Réponse recommandée |
|---|---|---|---|
| P0 | Mémoire fichier et limites locales au processus | Risque de concurrence et perte de coordination en multi-instance | Conserver une seule instance tant que la migration partagée n'est pas validée |
| P0 | Mission Engine sans persistance déclarée | Missions non durablement récupérables via ce moteur | Définir repository PostgreSQL et tests de reprise avant activation |
| P0 | Routes et responsabilités centralisées dans `server/index.js` | Couplage, difficulté de test et évolution | Extraire progressivement les routeurs par domaine sans changer les contrats publics |
| P1 | URL Gateway codée directement dans des composants frontend | Environnements et tests plus difficiles à gérer | Centraliser `API_BASE_URL` et injecter le client API |
| P1 | Statuts de capacité mêlant configuration et disponibilité | Risque d'afficher une capacité active sur simple présence de secret | Modèle de statut à plusieurs niveaux : code, config, test, disponibilité |
| P1 | Vérification structurelle/heuristique | Risque de prendre un contrôle de forme pour une preuve | Contrats séparés : structure, provenance, validation métier et preuve indépendante |
| P1 | Dépendances fournisseurs texte/média | Indisponibilité, coûts et verrouillage | Adaptateurs, plafonds, politique de repli explicite et alternatives testées |
| P1 | Builder sans exécution sandbox reliée au parcours | Attente utilisateur supérieure à la capacité effective | Garder le statut prévalidation tant que sandbox isolée non activée |
| P2 | Identité UI actuelle distincte du logo WEMAD souhaité | Cohérence de marque incomplète | Lot UI séparé après réception du fichier logo officiel |
| P2 | Observabilité surtout diagnostique | Diagnostic incomplet des parcours utilisateur | Traces corrélées et métriques par mission, fournisseur et module |

## 6. Roadmap de migration proposée

### G62-A — Cartographie et contrats
- **Destination :** documentation de référence de l'architecture et registre des capacités.
- **Résultat :** chaque module a un propriétaire, une frontière, une entrée/sortie, une dépendance et un statut prouvé.
- **Acceptation :** chemins et fonctions cités ; aucune capacité planifiée présentée comme active.
- **Retour arrière :** documentation seulement, aucun impact runtime.

### G62-B — Modularisation du Gateway
- **Destination :** routeurs Express par domaine et composition centralisée.
- **Résultat :** `server/index.js` devient un point de composition plus petit.
- **Acceptation :** mêmes routes, codes HTTP, schémas et contrôles de sécurité ; tests de contrat verts.
- **Retour arrière :** conserver l'ancien câblage jusqu'à équivalence des tests, migration par route.

### G62-C — Registre de capacités fondé sur les preuves
- **Destination :** statut distinct pour code intégré, configuration, test d'intégration récent et disponibilité runtime.
- **Résultat :** interface et audit ne confondent plus « configuré » et « opérationnel ».
- **Acceptation :** tests couvrant fournisseur absent, configuré, erreur, quota et indisponibilité ; aucune fuite de secret.
- **Retour arrière :** garder le schéma précédent en lecture compatible pendant la transition.

### G62-D — Persistance des missions
- **Destination :** repository PostgreSQL pour missions, tâches, événements, checkpoints et approbations.
- **Résultat :** reprise après redémarrage et transitions atomiques.
- **Acceptation :** tests d'intégration PostgreSQL, concurrence, idempotence, crash/reprise, migrations et sauvegarde/restauration.
- **Retour arrière :** migration additive, lecture contrôlée et procédure de retour documentée avant activation.

### G62-E — Mémoire et stockage multi-instance
- **Destination :** stockage partagé, isolation propriétaire, contrôle d'accès et rétention.
- **Résultat :** mémoire durable et coordination sûre.
- **Acceptation :** tests multi-connexion, concurrence, isolation, export, suppression et restauration.
- **Retour arrière :** export JSON vérifié avant migration ; aucune suppression de l'ancien stockage avant validation.

### G62-F — Runtime modèles et médias
- **Destination :** contrats communs pour texte, image, vidéo et audio, adaptateurs indépendants.
- **Résultat :** fournisseur remplaçable sans changer les flux métier.
- **Acceptation :** tests simulés et tests réels explicitement autorisés, limites de coûts, timeouts, retry et absence de double facturation.
- **Retour arrière :** adaptateur historique conservé derrière le même contrat.

### G62-G — Exécution sécurisée et sandbox
- **Destination :** exécution de projets isolée, éphémère, bornée et contrôlée.
- **Résultat :** Builder ne déclare un build réussi qu'après exécution réelle et preuve.
- **Acceptation :** isolation réseau/fichiers, quotas CPU/mémoire/temps, tests d'évasion, nettoyage et journalisation.
- **Retour arrière :** prévalidation seule reste disponible ; sandbox désactivable.

### G62-H — Observabilité et résilience
- **Destination :** corrélation mission/tâche/fournisseur, alertes, SLO et runbooks.
- **Résultat :** diagnostic de bout en bout sans secrets.
- **Acceptation :** tests d'indisponibilité fournisseur, file saturée, base inaccessible, redémarrage et reprise.
- **Retour arrière :** instrumentation non bloquante et désactivable.

**Ordre recommandé :** G62-A → G62-B/C → G62-D/E → G62-F/G → G62-H. Les lots peuvent être réordonnés uniquement sur la base de dépendances vérifiées.

## 7. Règles de livraison

- Une branche et une PR par lot significatif ; éviter les changements massifs.
- Chaque PR doit inclure tests, résultats CI, fichiers impactés, limites et procédure de rollback.
- Ne jamais lancer de tests fournisseurs payants sans autorisation explicite et plafond de coût.
- Aucun changement Render, secret, paiement ou migration de données de production sans autorisation distincte.
- Une fonctionnalité n'est « opérationnelle » qu'après test réel documenté dans l'environnement visé.
- Toute documentation doit indiquer le commit audité et sa date de révision.

## 8. Limites de cet audit

Cet audit est une analyse statique partielle du dépôt. Il ne remplace pas :
- l'exécution de `npm test` et `npm run build` sur la branche ;
- les tests d'intégration contre PostgreSQL ;
- l'inspection en lecture seule des services Render et de leurs journaux ;
- la vérification des variables d'environnement sans exposer leur valeur ;
- les essais de charge, sécurité, restauration et multi-instance.

**Décision proposée :** valider les frontières et contrats avant toute extraction ou migration. La prochaine PR doit compléter la cartographie par un registre de capacités et des tests de contrats, pas lancer une refonte générale.
