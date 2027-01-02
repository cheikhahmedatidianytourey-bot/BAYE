# G78 — Architecture du moteur génératif propriétaire BAYE

**Statut :** proposition d'architecture et étude de faisabilité — non exécutée, non entraînée, non intégrée.
**Branche :** feature/baye-g78-owned-generative-architecture-2026-12-24
**Principe :** aucune fusion, aucun déploiement, aucun fournisseur d'inférence et aucune dépense.

## 1. Objectif vérifiable

Construire à terme un moteur qui compose des réponses nouvelles à partir de paramètres appris par BAYE, sans envoyer les conversations à un fournisseur d'IA externe.

Dans le sens strict retenu par ce projet, « modèle propriétaire » signifie :
- architecture, code d'entraînement et pipeline contrôlés par BAYE ;
- corpus avec provenance, droits d'utilisation et règles de confidentialité vérifiables ;
- paramètres entraînés par BAYE (pas simplement des poids téléchargés d'un modèle pré-entraîné tiers) ;
- inférence exécutée localement, sans appel réseau à un fournisseur de génération ;
- versionnage, empreinte cryptographique, tests indépendants et possibilité de revenir à une version antérieure.

Les bibliothèques open source peuvent être des outils d'ingénierie remplaçables. Elles ne doivent pas être confondues avec un fournisseur de réponses. Leur licence, leur chaîne de dépendances et leur fonctionnement hors ligne devront être audités.

## 2. État de départ observé

- Le point d'entrée est un serveur Node.js ESM, Node 24, avec Express et tests Node natifs.
- Le parcours de conversation libre du serveur utilise actuellement l'adaptateur de fournisseur IA ; il ne constitue donc pas une génération autonome.
- G77 fournit un tokenizer Unicode/corpus borné et un classificateur Naive Bayes. Son code précise explicitement qu'il ne génère pas de texte.
- La PR #291 G77 est ouverte en brouillon et non fusionnée au moment de la rédaction. G78 ne doit pas importer ses modules tant que G77 n'a pas été revue et fusionnée.
- Aucun framework tensoriel, moteur Transformer ou poids génératifs BAYE n'a été confirmé dans les dépendances actuelles.

## 3. Architecture cible

    Conversation / Studio / Voice
              |
              v
    BAYE Conversation Orchestrator
              |
              +--> Local intent & policy gate
              |
              +--> Context and memory boundary
              |
              v
    BAYE Generation API (provider-neutral contract)
              |
              v
    BAYE Model Runtime
              |
              +--> tokenizer + vocabulary
              +--> BAYE-owned model weights
              +--> decoder-only Transformer inference
              +--> bounded decoding (temperature / top-k / stop)
              |
              v
    BAYE Output Verification
              |
              +--> schema / safety / refusal checks
              +--> deterministic tool results kept separate
              +--> uncertainty and unsupported-claim checks
              |
              v
    Text response --> optional device TTS

Les outils déterministes (calcul, statistiques, planification) restent séparés du modèle génératif. Un résultat de calcul vérifié ne doit pas être présenté comme une connaissance apprise du modèle.

## 4. Stratégie de modèle

### 4.1 Cible technique

Évaluer un petit Transformer autorégressif de type decoder-only, entraîné à prédire le prochain token. Cette architecture est une hypothèse de travail, pas une décision de performance déjà validée.

Le tokenizer doit préserver les langues et écritures visées par BAYE. Le prototype doit mesurer explicitement le français, l'anglais, le wolof, le pulaar et le bambara avant toute extension multilingue. Une tokenisation byte-fallback ou équivalente doit éviter de rendre les textes inconnus impossibles à encoder.

### 4.2 Deux niveaux à ne pas confondre

1. **Micro-modèle de preuve** : très petit modèle entraîné depuis une initialisation aléatoire, destiné à démontrer le pipeline complet (données → entraînement → checkpoint → chargement → génération). Il ne sera pas présenté comme un assistant généraliste.
2. **Modèle conversationnel BAYE** : objectif de long terme. Sa qualité dépendra de la quantité et de la qualité des données, du calcul disponible, de l'évaluation et des itérations d'entraînement. Aucun calendrier ni niveau de qualité ne peut être garanti avant benchmark.

Télécharger les poids d'un modèle ouvert pourrait servir à une expérimentation séparée, mais ne satisferait pas la définition stricte du modèle BAYE entraîné par BAYE. Ce chemin ne doit pas être substitué silencieusement à l'objectif.

## 5. Pipeline de données et d'entraînement

1. Collecte uniquement de données dont la provenance, la licence et le droit d'utilisation sont documentés.
2. Exclusion ou traitement des données personnelles, secrets, identifiants, conversations privées et contenus dont les droits sont incertains.
3. Déduplication, normalisation, détection de langue et contrôle de qualité.
4. Séparation entraînement / validation / test avant tout ajustement ; aucun chevauchement documentaire entre les ensembles.
5. Entraînement supervisé du prochain token avec journal des paramètres, graine, versions et métriques.
6. Checkpoints atomiques, manifeste versionné, checksum et procédure de restauration.
7. Évaluation sur des prompts conservés hors entraînement, puis tests adversariaux et multilingues.

Aucun texte utilisateur ne doit être ajouté automatiquement au corpus d'entraînement. L'apprentissage à partir des conversations nécessitera un consentement explicite, une politique de conservation et une fonction d'effacement vérifiable.

## 6. Contrat d'inférence

Le futur moteur doit exposer une interface indépendante du fournisseur, par exemple :
- generate({messages, maxTokens, temperature, topK, seed})
- inspectStatus()
- loadModel(manifest)

Le contrat réel devra :
- valider et borner toutes les entrées et sorties ;
- imposer des limites de contexte, de tokens générés, de temps et de mémoire ;
- vérifier la compatibilité tokenizer/poids/version ;
- ne jamais télécharger de poids ni contacter un endpoint externe à l'exécution ;
- retourner un statut explicite si le modèle manque, est invalide ou dépasse les ressources ;
- ne jamais remplacer silencieusement une erreur par une réponse inventée.

Les noms ci-dessus sont une spécification illustrative, pas des fonctions implémentées.

## 7. Réalité matérielle et déploiement

Le dépôt actuel est une application Node/Render ; cela ne prouve pas qu'un modèle peut s'y entraîner ou y être exécuté dans les limites mémoire/CPU du service. Le déploiement Render n'est pas, à lui seul, une preuve de fonctionnement hors connexion.

Pour une vraie autonomie hors réseau, l'inférence devra être disponible sur un appareil ou une machine locale, avec les poids nécessaires déjà présents. L'application Android devra pouvoir sélectionner ce runtime local et afficher clairement si elle est en mode local ou distant.

Avant de choisir le framework et la taille du modèle, mesurer sur les appareils cibles :
- RAM disponible et pic mémoire ;
- taille du vocabulaire et des poids ;
- temps de chargement ;
- tokens/seconde ;
- consommation énergétique et chauffe ;
- qualité sur le jeu de test tenu à l'écart.

Aucun modèle de taille fixe n'est imposé avant ces mesures. Un modèle trop grand pour les appareils réels ne sera pas qualifié d'opérationnel.

## 8. Sécurité, qualité et vérité

- Corpus avec manifeste de provenance/licence et journal d'import.
- Pas de secrets, clés, données privées ou contenus personnels dans les logs.
- Artefacts signés ou vérifiés par checksum ; chargement depuis un emplacement contrôlé.
- Limites anti-déni de service et arrêt propre des tâches d'entraînement.
- Vérification séparée des réponses générées et des sorties d'outils.
- Le modèle doit pouvoir répondre « je ne sais pas » ou demander une précision.
- Les scores de test doivent être publiés avec taille, composition et limites du jeu d'évaluation ; aucune métrique non mesurée.
- Le modèle ne doit pas être autorisé à exécuter librement du code, des commandes ou des actions externes.

## 9. Portes de validation obligatoires

| Porte | Preuve requise | État |
|---|---|---|
| G78-A | Architecture, limites et choix de runtime documentés | À examiner |
| G78-B | Prototype entraîné depuis poids aléatoires, sans poids tiers | Non commencé |
| G78-C | Checkpoint sauvegardé, checksum vérifié, rechargement identique | Non commencé |
| G78-D | Génération de texte nouvelle sans réseau ni fournisseur | Non commencé |
| G78-E | Test hors connexion reproductible sur appareil cible | Non commencé |
| G78-F | Évaluation tenue à l'écart + rapport RAM/vitesse/qualité | Non commencé |
| G78-G | Revue sécurité, licences, confidentialité et non-régression | Non commencé |

G78-A est documentaire. Il ne permet pas de déclarer BAYE génératif ou autonome.

## 10. Hors périmètre de cette étape

- aucun changement dans server/index.js, src/App.jsx ou src/Conversation.jsx ;
- aucune connexion du nouveau moteur au chat en production ;
- aucun remplacement ni retrait de primary ;
- aucun entraînement ou téléchargement massif ;
- aucune configuration Render, Firebase ou Android ;
- aucune fusion et aucun déploiement.

## 11. Séquence proposée après revue

- G78 : valider cette architecture et choisir un runtime après mesure des appareils.
- G79 : créer un micro-modèle expérimental entraîné depuis zéro et un pipeline de données contrôlé.
- G80 : implémenter l'inférence locale, le stockage et le chargement de checkpoints.
- G81 : évaluer indépendamment la génération, le mode avion, la mémoire, la vitesse et la qualité.
- G82 : intégrer progressivement le moteur dans Conversation et Studio derrière un mode expérimental, sans retirer le fournisseur de secours avant preuve.

**Règle de sortie :** tant que G78-B à G78-G ne sont pas prouvées, le statut reste « architecture définie / génération propriétaire non opérationnelle ».
