# G80 — Protocole d'évaluation du micro-modèle BAYE

**Statut :** banc d'évaluation expérimental, local et non intégré à la production.
**Dépendance :** G79, branche `feature/baye-g79-micro-generative-prototype-2026-12-24`.
**Données :** fichiers fournis localement par l'opérateur ; aucun corpus n'est embarqué, téléchargé ou envoyé.
**Effet :** le banc crée un modèle en mémoire, l'entraîne uniquement sur le corpus d'entraînement et écrit un rapport JSON sur stdout. Il ne sauvegarde ni checkpoint ni corpus.

## Objectif mesurable

G80 sépare l'apprentissage de l'évaluation :

1. initialiser un modèle avec une graine connue ;
2. mesurer le corpus tenu à part avant apprentissage ;
3. entraîner exclusivement sur le corpus d'entraînement ;
4. calculer les métriques d'apprentissage ;
5. mesurer à nouveau le corpus tenu à part après apprentissage ;
6. mesurer temps mur, temps CPU, latence de génération et variation mémoire du processus ;
7. effectuer trois générations d'échauffement puis 25 mesures de latence ;
8. répéter la génération avec la même graine afin de contrôler la reproductibilité au sein de l'exécution.

Le corpus tenu à part n'est jamais passé à `trainMicroModel`. Le CLI refuse deux fichiers dont le contenu UTF-8 est exactement identique. Cette vérification ne détecte pas les doublons partiels, paraphrases ou fuites sémantiques : la séparation doit être préparée et vérifiée par la personne qui fournit les données.

## Préparer les corpus

Préparer deux fichiers locaux distincts :

- `training.txt` : exemples autorisés pour l'entraînement ;
- `held-out.txt` : exemples séparés, jamais utilisés pour entraîner ou choisir les paramètres.

Les fichiers doivent contenir entre 2 et 10 000 octets UTF-8 valides chacun. La lecture est plafonnée à 10 001 octets ; le CLI rejette les fichiers trop grands, modifiés pendant la lecture ou contenant une séquence UTF-8 invalide. Le modèle G79 applique aussi son budget d'entraînement de 20 000 mises à jour ; une combinaison corpus/époques dépassant ce budget est refusée.

N'utiliser que des textes détenus ou explicitement autorisés. Exclure les données personnelles, conversations privées, secrets, identifiants, contenus sous licence incertaine et données confidentielles. Ne pas placer de corpus dans Git, une PR, un ticket ou les journaux CI. Le script n'affiche pas le contenu et ne l'enregistre pas, mais l'opérateur reste responsable de ses fichiers et de son terminal.

## Exécution locale

Depuis la racine du dépôt :

```bash
node server/scripts/benchmark-owned-micro-model.js ./training.txt ./held-out.txt 2 20261224
```

Arguments : corpus d'entraînement, corpus tenu à part, nombre d'époques (défaut 2), graine entière (défaut 20261224). Le rapport JSON est produit sur stdout ; les erreurs sont envoyées sur stderr. Le banc n'écrit pas de checkpoint.

## Métriques

- `meanCrossEntropyNatsPerByte` : entropie croisée moyenne pour prédire le prochain octet sur les séquences évaluées.
- `perplexityPerByte` : exponentielle de cette entropie croisée. Elle mesure la difficulté prédictive au niveau octet, pas la qualité d'une réponse.
- `trainingInitialLossNatsPerByte` et `trainingFinalLossNatsPerByte` : évolution sur le corpus d'entraînement.
- `heldOutBeforeTraining` et `heldOutAfterTraining` : métriques calculées sur les mêmes exemples tenus à part avant et après entraînement. Une variation favorable n'est pas garantie et doit être rapportée telle quelle.
- `trainingWallMs`, `trainingCpuMs`, `evaluationWallMs`, `generationMedianMs`, `generationP95Ms` : durées observées dans le processus. La génération est échauffée trois fois avant 25 mesures ; le P95 reste une estimation descriptive, pas un SLA.
- `environment` : version Node, plateforme et architecture pour documenter l'environnement de mesure.
- `rssDeltaBytes` et `heapUsedDeltaBytes` : variation de mémoire observée entre deux instantanés du processus, pas le pic mémoire exact.

Aucune valeur seuil de performance n'est imposée dans la CI : CPU, charge système, runtime Node et architecture matérielle modifient les mesures. Pour comparer deux versions, employer le même appareil, la même version Node, les mêmes corpus, le même seed et le même nombre d'époques. Répéter les campagnes et rapporter les variations. Une diminution de perplexité sur données tenues à part est un signal prédictif, pas une preuve de compréhension ou de qualité conversationnelle.

## Langues et qualité humaine

Le score étant byte-level, ne pas comparer directement des scores issus de langues ou de distributions différentes. Mesurer chaque langue sur ses propres ensembles autorisés et documenter les tailles et la provenance sans publier les textes.

Le générateur G79 limite encore ses nouveaux octets à l'ASCII imprimable. Il ne peut donc pas produire correctement les accents français ni les caractères propres aux autres langues. Le banc peut calculer une perte sur des octets UTF-8, mais cela ne qualifie pas la génération française, wolof, pulaar, bambara ou multilingue.

Une qualification linguistique future doit ajouter des jeux d'évaluation détenus/licenciés, des tâches et références séparées, une revue humaine indépendante et des tests de non-régression. Ne pas transformer le score byte-level en score sémantique.

## Portes de validation G80

- [ ] Provenance et autorisation des corpus documentées hors du dépôt.
- [ ] Ensembles entraînement / évaluation préparés séparément et contrôlés contre les fuites.
- [ ] Résultats reproductibles avec même seed, mêmes paramètres, mêmes données et même runtime.
- [ ] Mesures comparables sur plusieurs seeds et plusieurs exécutions.
- [ ] Temps et mémoire rapportés sur matériel identifié, sans les présenter comme universels.
- [ ] Revue humaine des sorties sur des consignes de test non utilisées pour l'entraînement.
- [ ] Aucune intégration à Conversation/Studio avant une décision distincte.

## Limites de périmètre

G80 est un outil local d'expérimentation. Il ne crée pas un modèle plus puissant, ne prouve pas l'autonomie de BAYE, n'effectue pas de raisonnement général, n'apprend pas en continu et ne remplace aucun fournisseur. Aucune route API, interface, configuration Android/Render, dépense, fusion ou déploiement n'est inclus.
