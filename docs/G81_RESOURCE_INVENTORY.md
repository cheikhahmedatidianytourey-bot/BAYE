# G81-A — Inventaire des ressources BAYE

**Date de l'audit :** 24 décembre 2026  
**Référence du code audité :** `0657004fb41ed44093e71514deea08551113ac54`  
**Branche de travail :** `integration/g81-global-capabilities-2026-12-24`  
**Méthode :** inspection statique des fichiers du dépôt, des routes Express, des composants React, des contrats et des workflows. Aucun appel fonctionnel à la production n'est effectué par cet inventaire.

> Cet inventaire constate la présence de code et ses branchements visibles. Il ne certifie pas qu'un fournisseur, une route ou une interface fonctionne actuellement en production. Les statuts « présent dans le code » et « opérationnel après test de bout en bout » sont volontairement distincts.

## 1. Synthèse

Le dépôt comporte une application React/Vite, une passerelle Node.js/Express, des modules spécialisés et des tests automatisés. Plusieurs capacités existent déjà, mais elles sont exposées par des parcours séparés.

Le point de convergence actuel est incomplet :

- Le parcours de conversation de Studio et le composant Conversation distinct envoient tous deux leurs messages à `POST /api/chat`.
- `server/local-chat-engine.js` traite localement un ensemble restreint d'intentions déterministes.
- Le routeur multidomaine `server/ai/domain-router.js` est utilisé par `POST /api/generate`, mais le chemin génératif normal de `POST /api/chat` ne l'appelle pas pour choisir un module spécialisé.
- Academy, Agent, Builder et Motion disposent de parcours spécifiques.
- Les outils de la boîte à outils ouvrent Studio avec un type choisi, mais le composant Studio audité ne consomme pas ce type et n'appelle pas sa fonction `generate()`. Ce raccourci n'effectue donc pas encore l'action annoncée.
- Des routes internes de mémoire, d'outils, de calcul, de file de tâches et d'exécution contrôlée sont protégées par des secrets serveur ; elles ne doivent pas être exposées directement au navigateur.

**Conclusion G81-A :** la priorité est un contrat de capacités unique et un routeur central sûr, en réutilisant les fonctions métier existantes. Il ne faut ni recopier les modules ni transmettre des secrets internes au frontend.

## 2. Carte de l'interface

Le registre de navigation dans `src/navigation.js` contient :

| Espace | Composant / source | Parcours constaté |
|---|---|---|
| Accueil | `src/App.jsx` | Présente des raccourcis vers les espaces fonctionnels. |
| Studio | `src/App.jsx` | Conversation intégrée avec `POST /api/chat`. Une fonction `generate()` appelle `POST /api/generate`, mais son absence d'appel dans le JSX Studio a été constatée à l'audit. |
| Chat / Conversation | `src/Conversation.jsx` | Interface conversationnelle séparée, elle aussi connectée à `POST /api/chat`. |
| Agent | `src/Agent.jsx` | Formulaire spécialisé connecté à `POST /api/agent`. |
| Academy | `src/Academy.jsx` | Parcours pédagogique et recherche mathématique spécialisés. |
| Motion | `src/App.jsx` | Interface de génération d'image et de vidéo, selon la configuration fournisseur. |
| Builder | `src/AppBuilder.jsx` | Génération de manifeste de projet, édition de fichiers, export ZIP et prévalidation. |
| Outils | `src/App.jsx` | Cinq raccourcis : Texte, Idée de projet, Plan, Code, Message. Ils ouvrent Studio avec un type, mais le type n'est pas consommé dans l'expérience Studio actuelle. |
| Profil / OWNER | `src/Profile.jsx`, `src/OwnerDashboard.jsx` | Espaces distincts ; OWNER est soumis à authentification/autorisation côté API. |

Autres composants transversaux : `src/components/Sidebar.jsx`, `src/components/MobileNav.jsx`, `src/components/BayePlusMenu.jsx`, `src/chat-request.js`, `src/chat-origin.js`, `src/media-availability.js` et `src/media-prompt.js`.

### Écarts UI identifiés

1. Studio possède sa propre conversation et Chat possède un composant Conversation distinct. Les deux appellent `/api/chat`, mais leur état de conversation côté navigateur n'est pas partagé.
2. Le type sélectionné dans les raccourcis Outils n'est pas transmis à un parcours qui l'exploite.
3. Motion, Academy, Agent et Builder sont des écrans dédiés, pas encore des destinations d'un routeur d'intentions depuis la conversation globale.
4. Le menu BAYE Plus de Conversation propose l'accès à la création d'image ; l'import de fichiers y est explicitement indiqué « en préparation ».

## 3. Carte des capacités backend

### 3.1 Conversation, génération et raisonnement

| Capacité | Entrée existante | Module | Statut code |
|---|---|---|---|
| Dialogue conversationnel | `POST /api/chat` | `server/index.js`, `server/local-chat-engine.js`, `server/studio-engine.js` | Présent ; réponse générative dépend du fournisseur configuré. |
| Traitement local limité | Interne à `/api/chat` | `server/local-chat-engine.js` | Présent : salutations, identité BAYE, calcul arithmétique simple, statistiques texte, préparation de plans déterministes. Ce n'est pas un LLM. |
| Génération spécialisée | `POST /api/generate` | `server/ai/domain-router.js`, `server/studio-engine.js` | Présente ; routeur lexical par mots-clés et fournisseur externe. |
| Catalogue de capacités | `GET /api/capabilities` | `server/ai/domain-router.js`, adaptateurs fournisseurs, contrat quantum | Présent ; décrit les configurations et les limites, ne prouve pas une génération réelle. |
| Noyau indépendant | `GET /api/independent-core/status`, routes runtime/outils | `server/independent-core.js`, `server/owned-runtime.js` | Fondation déterministe ; pas de modèle neuronal entraîné. |
| Contrôle de sortie | Interne aux parcours de génération | `server/verification-layer.js`, `server/studio-quality-evaluation.js` | Contrôles structurels / heuristiques ; pas de preuve factuelle indépendante. |

Le chemin `/api/chat` valide l'historique, essaie `resolveLocalChat()`, puis appelle le fournisseur configuré pour les demandes non reconnues localement. Le chemin externe utilise `buildBayeCorePrompt()` et `buildStudioInstruction()`. Le routeur `buildDomainSystemPrompt()` de `server/ai/domain-router.js` est employé par `/api/generate`, pas par le chemin normal de génération conversationnelle de `/api/chat`.

### 3.2 Modules spécialisés

| Module | Routes / contrat | Dépendances et limites | Statut code |
|---|---|---|---|
| Academy | `GET /api/academy/catalog`, `POST /api/academy/solve`, `GET /api/academy/research/status`, `POST /api/academy/research` | Fournisseur IA configuré. La seconde lecture de `solve` utilise le même modèle et n'est pas indépendante. Le Discovery Lab utilise plusieurs étapes avec le même fournisseur ; aucune recherche web, preuve formelle ou consensus indépendant. Les programmes du catalogue sont `framework_pending`. | Présent, fournisseur-dépendant. |
| Agent | `POST /api/agent` | Deux appels texte (plan puis résultat) avec le fournisseur configuré, ou adaptateur GIGUEK si `BAYE_GIGUK_ENABLED=true`. La portée documentée est la génération de texte ; pas d'action externe. | Présent, fournisseur/adaptateur-dépendant. |
| Builder | `POST /api/projects/generate`, `POST /api/projects/build-test` | Génération de manifeste via fournisseur IA. Par défaut, prévalidation structurelle ; build réel uniquement si sandbox Render configuré et activé. Le code généré n'est pas exécuté par défaut. Les fichiers affichés restent dans la session navigateur. | Fondation MVP présente, exécution sandbox conditionnelle. |
| Motion — image | `POST /api/media/generate` type `image` | Cloudflare Workers AI ; nécessite `CLOUDFLARE_ACCOUNT_ID` et `CLOUDFLARE_API_TOKEN`. Quota et sortie à confirmer par test réel. | Adaptateur présent, fournisseur-dépendant. |
| Motion — vidéo | `POST /api/media/generate` type `video`, `GET /api/media/status` | fal.ai/Kling, nécessite `FAL_KEY` et un solde valide ; aucune gratuité récurrente n'est garantie. | Adaptateur présent, fournisseur-dépendant et potentiellement payant. |
| Routage multidomaine | Fonction `routeBayeDomain()` et `buildDomainSystemPrompt()` | 20 domaines environ, correspondance lexicale déterministe ; ce n'est pas une classification sémantique évaluée. | Présent, branchement global incomplet. |

### 3.3 Outils locaux, mémoire et infrastructure

| Ressource | Contrat | Garde-fous / dépendances | Statut code |
|---|---|---|---|
| Calculatrice sûre | `executeSafeTool('calculator', ...)` | Parseur arithmétique borné ; exposé dans le catalogue d'outils sûrs. Les routes administratives `/api/independent-core/tools/*` exigent le jeton de file de tâches. | Présente ; utilisée par le traitement local de certaines demandes de conversation. |
| Statistiques de texte | `executeSafeTool('text_stats', ...)` | Limite de taille du texte ; outil déterministe. | Présente ; utilisée par le traitement local de certaines demandes de conversation. |
| Workflow local | `runSafeWorkflow()` | Jusqu'à cinq étapes séquentielles, arrêt sur échec, reçus SHA-256 ; effets externes désactivés. | Présent, petit catalogue d'outils seulement. |
| Owned Runtime / Independent Core | `runOwnedRuntime()`, `buildMissionPlan()` | Routage et planification déterministes, aucune action externe. | Fondation présente ; non équivalente à un modèle génératif. |
| Memory Engine | `GET /api/memory/status`, `GET /api/memory/search`, `POST /api/memory`, `DELETE /api/memory/:id`, `DELETE /api/memory` | `BAYE_MEMORY_TOKEN` de 32 caractères minimum. Stockage fichier JSON ; durabilité après redéploiement dépend d'un disque persistant. Accès non raccordé au dialogue utilisateur dans le flux audité ; ne pas exposer le jeton au frontend. | Implémentation présente, intégration conversationnelle et durabilité à vérifier. |
| File de tâches contrôlée | `/api/controlled-task-queue/*` | Jeton `BAYE_TASK_QUEUE_TOKEN`, PostgreSQL, migration 031 et secret HMAC ; routes internes. | Intégration conditionnelle à l'infrastructure. |
| Execution Gate | `GET /api/execution-gate/status`, `POST /api/execution-gate/inspect` | Jeton de file de tâches ; précontrôle allowlist/manifeste seulement. `executionEnabled=false`, aucun dispatch. | Précontrôle uniquement. |
| Compute Worker / planificateur | `/api/compute-worker/*`, `/api/parallel-compute/*` | Routes protégées ; capacité de calcul mesurée selon l'environnement, pas de GPU ou de distribution revendiqués par défaut. | Infrastructure et planification, pas une capacité d'action générale utilisateur. |
| SENTINEL / monitoring | `/api/sentinel/*`, `/api/monitor/check`, `/api/operational-audit` | Secret `BAYE_MONITOR_SECRET` et contrôles d'accès. | Surveillance opérationnelle, pas une fonctionnalité de dialogue public. |
| Quantum | `GET /api/quantum/status`, `POST /api/quantum/circuits/validate` | Validation de contrat seulement ; `executionPerformed=false`, aucun fournisseur quantique appelé. | Validation uniquement. |
| Identité / vérification | `server/baye-core.js`, `server/independent-verifier.js`, tests associés | Les vérifications structurelles et heuristiques ne valent ni preuve formelle ni recherche documentaire. | Fondations présentes et bornées. |

### 3.4 Comptes, abonnements, paiements et contrôle propriétaire

- Comptes : `POST /api/accounts/register`, `POST /api/accounts/login`, `GET /api/accounts/me`, `POST /api/accounts/logout`. Dépendance au magasin de quotas/comptes et à la base de données configurée.
- Quotas : `/api/subscription-plans`, `/api/subscription-usage` et middleware `enforceFreeQuota()`. Les limites de requêtes et quotas doivent être préservés lors du routage central.
- Paiements : `/api/payment-methods` indique les prestataires comme prévus ou à valider ; facturation désactivée. `/api/payment-verification/check-record` vérifie la structure d'un enregistrement, pas l'authenticité d'un paiement.
- OWNER : routes d'administration et d'audit protégées par les mécanismes d'authentification propriétaire ; hors du routeur public de conversation.

Ces ressources ne doivent pas être appelées automatiquement depuis la conversation globale sans identité, permission, quota et politique adaptés.

## 4. Fichiers et ensembles de tests repérés

### Frontend
- `src/App.jsx`, `src/Conversation.jsx`, `src/Academy.jsx`, `src/Agent.jsx`, `src/AppBuilder.jsx`, `src/Profile.jsx`, `src/OwnerDashboard.jsx`.
- Navigation/composants : `src/navigation.js`, `src/components/Sidebar.jsx`, `src/components/MobileNav.jsx`, `src/components/BayePlusMenu.jsx`.
- Contrats UI : `src/chat-request.js`, `src/chat-origin.js`, `src/media-availability.js`, `src/media-prompt.js`.

### Backend
- Conversation et identité : `server/index.js`, `server/local-chat-engine.js`, `server/baye-core.js`, `server/studio-engine.js`, `server/chat-contract.js`.
- Routage et noyau local : `server/ai/domain-router.js`, `server/independent-core.js`, `server/owned-runtime.js`, `server/tool-execution.js`, `server/safe-workflow.js`.
- Modules : `server/academy/*`, `server/app-builder.js`, `server/project-build-test-*.js`, `server/ai/media-adapter.js`.
- Mémoire et infrastructure : `server/memory-engine.js`, `server/ai/controlled-task-queue.js`, `server/ai/durable-controlled-task-queue.js`, `server/ai/controlled-execution-gate.js`, `server/ai/parallel-*.js`, `server/baye-monitor.js`, `server/operational-audit.js`.
- Facturation/accès : `server/account-quota-store.js`, `server/subscription-policy.js`, `server/billing-core.js`, `server/owner-*.js`, `server/persistent-usage.js`.

### Tests existants pertinents
- Conversation locale et API : `server/local-chat-engine.test.js`, `tests/local-chat-api-smoke.test.js`, `tests/studio-engine-conversation.test.js`, `test/chat-contract.test.js`.
- Routage et outils : `server/ai/domain-router.test.js`, `tests/tool-execution.test.js`, `tests/safe-workflow.test.js`, `tests/independent-core-api-smoke.test.js`.
- Modules : `server/academy/engine.test.js`, `tests/app-builder.test.js`, `tests/project-build-test-api.test.js`, `tests/project-build-test-runner.test.js`, `server/ai/media-adapter.test.js`, `src/media-availability.test.js`.
- Limites et infrastructure : `tests/subscription-policy-enforcement.test.js`, `tests/account-quota-store.test.js`, `tests/controlled-execution-gate.test.js`, `tests/durable-controlled-task-queue.test.js`, `tests/owner-middleware.test.js`.
- Contrats UI et non-régression : `tests/conversation-mobile-send.test.js`, `tests/baye-plus-menu-contract.test.js`, `tests/global-api-smoke.test.js`, `studio-quality-ui-contract.test.js`.

### CI constatée
- `BAYE CI` : pour les pull requests, syntaxe backend, `npm test` et `npm run build`. Le déclencheur push déclaré dans le workflow est limité à une autre branche nommée ; une push sur G81 n'est donc pas, à elle seule, couverte par ce déclencheur.
- `BAYE Core Tests` : pull requests, push sur `main` et déclenchement manuel ; PostgreSQL de test, migrations 027 à 031 et tests.
- Le workflow dependency audit et les autres workflows doivent être examinés séparément pour déterminer les contextes de statut réellement applicables à la protection de `main`.

Le nom exact des contrôles GitHub exigibles doit être récupéré depuis les exécutions de PR avant d'activer une règle de branche qui rendrait une vérification obligatoire.

## 5. Architecture cible G81

Le routeur central doit être une couche métier réutilisable par `/api/chat` et les interfaces, et non un appel HTTP du serveur vers ses propres endpoints.

Chaque capacité doit décrire au minimum :

- `id` stable et version du contrat ;
- intentions/conditions de routage explicites ;
- module ou fonction métier cible ;
- schéma d'entrée et limites de taille ;
- préconditions et disponibilité réelle ;
- niveau d'autorisation requis ;
- politique de quota et de coût ;
- caractère local, fournisseur-dépendant ou externe ;
- résultat normalisé, erreurs typées et statut de vérification ;
- indication claire si la réponse est un plan, une prévalidation ou une exécution réelle.

### Ordre recommandé

1. **G81-A — Inventaire :** ce document, à enrichir à mesure que les dépendances et contrats sont vérifiés.
2. **G81-B — Contrat central :** registre unique, validation des intentions et des entrées, résolution des capacités inconnues sans appel arbitraire.
3. **G81-C1 — Outils locaux :** calculatrice, statistiques, planification déterministe et routage par domaines, via fonctions métier internes et tests unitaires.
4. **G81-C2 — Génération de texte :** réutiliser le fournisseur et les consignes spécialisées existantes dans le chemin conversationnel, sans doubler les appels ni contourner quotas/rate limits.
5. **G81-C3 — Modules spécialisés :** Academy, Agent, Builder et Motion par transfert explicite ou service métier partagé ; chaque parcours doit garder ses validations et limites.
6. **G81-C4 — Mémoire :** ne connecter qu'après définition du lien identité/session, de l'isolation des données, de la rétention et de la durabilité. Le jeton serveur ne doit jamais sortir du backend.
7. **G81-D — UX globale :** conversation comme point d'entrée, retour du module mobilisé, statut exact, puis ouverture de l'espace spécialisé lorsqu'il est nécessaire.
8. **G81-E — Preuves :** tests de contrat, intégration, erreurs, indisponibilité fournisseur, quotas, sécurité et parcours réels sur téléphone.

## 6. Hors périmètre de l'intégration initiale

- Entraîner un modèle neuronal ou déclarer le modèle propriétaire prêt.
- Fusionner les prototypes G79/G80.
- Activer une action externe ou l'exécution générale de tâches.
- Contourner les secrets, autorisations, quotas ou limites de coûts.
- Activer paiements ou abonnements live.
- Exposer mémoire, contrôle propriétaire, file de tâches, workers ou endpoints internes au navigateur.
- Retirer des interfaces spécialisées avant que le parcours central équivalent soit prouvé.
- Déployer sur Render avant validation et autorisation explicite.

## 7. Critère de sortie G81-A

G81-A est considéré comme documenté lorsque chaque ressource a :
1. un point d'entrée vérifié dans le code ;
2. ses dépendances et gardes d'accès identifiées ;
3. un statut de maturité honnête ;
4. une décision : intégrer maintenant, transférer vers espace spécialisé, différer, ou exclure du parcours public.

Le présent document établit une première cartographie statique basée sur le commit cité. Il ne remplace pas l'inspection de chaque contrat et des tests ; aucune capacité n'est certifiée opérationnelle par ce document.

**Règle de livraison : réutiliser, connecter, tester, prouver, puis exposer.**


## 8. Extension G81 — BAYE NEXT et entrée multimodale (première intégration)

**Branche de travail :** `integration/g81-global-capabilities-2026-12-24`

### BAYE Global — Images et vidéos

Une première chaîne d'entrée multimodale est ajoutée au parcours Conversation :

- BAYE Plus permet de sélectionner des images JPEG/PNG/WebP et des vidéos MP4/WebM/MOV depuis l'appareil.
- Les images sont redimensionnées et compressées localement dans le navigateur avant envoi.
- Une vidéo de 90 secondes maximum est transformée localement en quatre images représentatives maximum. Le fichier vidéo brut n'est pas téléversé dans cette première version.
- Le contrat `POST /api/chat` accepte les images uniquement dans le dernier message utilisateur, sous forme de data URLs image base64 autorisées, avec limites de quantité, taille et total.
- Le corps JSON de `/api/chat` possède une limite dédiée de 8 Mo ; les autres routes conservent leur limite de 20 Ko.
- Le provider adapter accepte le format multimodal OpenAI-compatible après validation stricte.
- Le traitement vision reste désactivé par défaut. Il exige `AI_VISION_ENABLED=true`, `AI_API_KEY` et un modèle (`AI_VISION_MODEL` ou `AI_MODEL`) explicitement vérifié comme compatible avec les images.
- Le statut est exposé dans `GET /api/capabilities` sous `vision`.
- Les images ne sont pas persistées par la nouvelle chaîne. Elles restent dans l'état de conversation du navigateur pendant la session ; le serveur les transmet au fournisseur explicitement configuré si la vision est activée.

### Limites déclarées

- L'analyse d'image dépend d'un fournisseur et d'un modèle compatibles ; aucune activation automatique ni bascule fournisseur n'est ajoutée.
- La compréhension vidéo est limitée à l'analyse de quatre images échantillonnées. Il n'y a pas d'analyse native de toute la vidéo, de son audio, ni de transcription audio.
- L'activation de la vision peut entraîner des coûts chez le fournisseur configuré. Elle doit rester désactivée tant que le coût et le quota n'ont pas été vérifiés par l'opérateur.
- La sélection locale d'un fichier et sa préparation ne certifient pas que le fournisseur saura l'analyser ; un test réel de bout en bout reste requis.

### BAYE Video Cleaner / suppression de filigrane

L'inventaire récursif de ce dépôt web ne contient pas le module de suppression de filigrane vidéo évoqué dans le projet Android BAYE. Aucun bouton de nettoyage ne doit donc être relié à une fonction simulée. Le portage doit attendre l'accès à la source du module Android, puis être audité pour les formats, les techniques de détection, les limites et les droits d'usage. Les filigranes d'attribution ou de provenance d'autrui ne doivent pas être supprimés sans autorisation.

### BAYE NEXT — couche visuelle

Une couche CSS bleu nuit / or a été ajoutée pour harmoniser l'identité visuelle, les composants de conversation, le menu BAYE Plus et les cartes existantes. Il s'agit d'une évolution de style conservatrice : elle ne remplace pas encore toute la navigation ni ne fusionne physiquement les composants Studio, Academy, Motion, Builder et Agent.

### Statut de cette extension

- **Intégré dans la branche :** sélecteur média, préparation locale, contrat multimodal borné, adaptation du timeout client, statut vision contrôlé par configuration, couche visuelle BAYE NEXT.
- **À valider par CI :** syntaxe, tests unitaires et build frontend.
- **Dépendant fournisseur :** analyse réelle des images et images vidéo échantillonnées.
- **Non intégré dans ce dépôt :** portage du module Android Video Cleaner / watermark remover.
- **Non revendiqué :** analyse audio vidéo, compréhension native de la vidéo complète, fonctionnement multimodal en production sans configuration et test réel.


## 9. G81-B — Contrat central et routage de BAYE Global

La branche ajoute `server/global-capability-router.js` et son test unitaire associé.

### Contrat public

Chaque capacité du catalogue expose un identifiant stable, un module, un statut, un mode d'exécution, l'éventuelle dépendance à un fournisseur et l'absence d'effets externes dans les parcours répertoriés. Le catalogue est disponible sous `GET /api/capabilities`, propriété `global`.

Capacités initialement déclarées :
- CORE : calculatrice, statistiques textuelles, préparation locale de plans.
- GLOBAL : conversation textuelle dépendante du fournisseur configuré.
- VISION : analyse d'image et d'images extraites d'une vidéo, configuration visuelle explicite requise.
- ACADEMY, AGENT, BUILDER et MOTION : espaces spécialisés et points de soumission existants, dépendants de leurs conditions propres.
- VIDEO CLEANER : absent du dépôt web audité, non intégré.

### Routage depuis POST /api/chat

Le parcours conversationnel global utilise désormais le routage disciplinaire existant `buildDomainSystemPrompt()` pour préparer les réponses génératives et exposer `domainRouting` dans les métadonnées. Ce routage est lexical/déterministe ; il ne constitue pas une classification sémantique ni une validation scientifique.

Pour les demandes explicitement reconnaissables comme relevant d'un espace spécialisé, `resolveGlobalCapability()` retourne un transfert contrôlé :
- Création d'image ou de vidéo → Motion.
- Exercice, cours ou correction pédagogique → Academy.
- Création d'application, site ou logiciel → Builder.
- Demande explicite à BAYE Agent → Agent.

Le serveur répond avec `kind: global_module_handoff`, un identifiant de capacité et les champs `executionStarted: false` / `requiresUserAction: true`. Il n'appelle aucune route spécialisée à ce stade.

### Transfert UI

BAYE Global affiche un bouton d'orientation. Le clic ouvre l'espace spécialisé et préremplit la demande ; l'utilisateur doit ensuite vérifier les paramètres et appuyer lui-même sur le bouton de soumission du module.

Les écrans spécialisés existants sont conservés. Le parcours de transfert n'expose aucun secret et ne contourne aucun contrôle de quota, d'authentification ou de fournisseur.

### Limites

- Le routeur s'appuie sur des mots-clés explicites ; les formulations non reconnues restent dans le dialogue ordinaire.
- Le transfert vers un module n'est pas une exécution, une réservation de quota ni une promesse de disponibilité.
- Les modules spécialisés n'ont pas encore été fusionnés dans un même moteur d'exécution : ils restent des espaces et des routes distincts.
- Les contrôles d'intégration et les essais sur téléphone restent nécessaires.

**Statut G81-B :** contrat central documenté et premier routage de transfert intégré ; couverture automatisée ajoutée. L'intégration métier directe des services spécialisés demeure progressive.


## 10. G81-C — Raccordement des raccourcis Outils au mode de demande

Les cinq raccourcis `Texte`, `Idée de projet`, `Plan`, `Code` et `Message` continuent d'ouvrir Studio, mais leur type est désormais transmis à `POST /api/chat`.

- Le transport client ajoute `kind` uniquement lorsqu'il est fourni.
- Le serveur accepte une liste fermée de types et rejette les valeurs inconnues avec HTTP 400.
- Le type validé est utilisé par le routeur disciplinaire `buildDomainSystemPrompt()` et par les consignes Studio.
- Le mode sélectionné est visible dans l'interface Studio ; le parcours Global standard conserve le type `Conversation` par défaut.

Cette intégration corrige la perte du type sélectionné sans modifier les routes spécialisées, les quotas ou la logique de paiement. Les tests de contrat transport/UI et le smoke test API couvrent le transfert et le refus d'un type invalide.


## 11. Statuts fournisseur détaillés

Les transferts Academy, Agent et Builder indiquent maintenant si le fournisseur génératif principal est configuré. Le fait qu'un écran soit accessible ne signifie pas que la génération peut démarrer. Le statut reste « fournisseur configuré, quota non vérifié » tant qu'un parcours réel n'a pas confirmé la réponse du fournisseur.

Pour la conversation globale, la disponibilité Vision est exposée séparément. Le frontend affiche cet état et ne retransmet plus les anciens data URLs image à chaque nouveau tour : après leur première analyse, l'historique précédent conserve le texte de la demande et de la réponse, tandis que les nouveaux médias sont joints au seul message courant.


## 12. G81-C1 — Outils locaux effectivement accessibles depuis BAYE Global

Le flux `POST /api/chat` appelle le moteur local déterministe avant de demander un fournisseur génératif. Le catalogue Global expose maintenant explicitement ces capacités locales :

- `core.greeting` : accueil local ;
- `core.identity` : identité BAYE issue de la configuration serveur ;
- `core.calculator` : calcul arithmétique limité et vérifié ;
- `core.text_stats` : décompte local de mots, caractères et lignes ;
- `core.mission_plan` : préparation déterministe d'un plan, sans exécution des tâches.

Chaque réponse locale fournit un identifiant de capacité, un libellé et un statut de traitement, avec `externalProviderCalled: false`. L'interface Global affiche le nom de la capacité locale mobilisée au lieu d'une simple indication générique.

### Vérification API sans fournisseur

Le smoke test démarre le gateway avec `AI_API_KEY` vide, puis vérifie via `POST /api/chat` :
- calculatrice : résultat déterministe et origine locale ;
- statistiques textuelles : résultat déterministe et origine locale ;
- préparation de plan : statut `prepared_locally` et `executionPerformed: false`.

Ces tests démontrent le chemin local du backend dans un environnement de test sans clé fournisseur. Ils ne certifient pas encore le parcours de production sur téléphone.
