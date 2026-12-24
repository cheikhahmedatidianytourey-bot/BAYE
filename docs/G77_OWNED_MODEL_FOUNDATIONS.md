# BAYE G77 — Fondations du modèle textuel propriétaire

## Portée

G77 reprend proprement, depuis la branche principale actuelle, les éléments expérimentaux issus des travaux G74, G75 et G76 :

- tokenisation Unicode déterministe et préparation bornée d'un corpus ;
- classificateur multinomial Naive Bayes exécuté sur CPU ;
- sérialisation locale d'un artefact de classification avec contrôle SHA-256 ;
- routes API protégées par un secret distinct d'au moins 32 caractères ;
- tests négatifs sur les limites, les données invalides et l'altération d'un artefact.

## Limite fonctionnelle essentielle

Cette étape ne fournit **pas** de génération libre, de modèle de langage, de dialogue autonome ni de remplacement du fournisseur de conversation. Le classificateur choisit une étiquette parmi celles apprises ; il ne rédige pas de réponse.

## API expérimentale

Les routes /api/owned-models/* sont protégées par BAYE_OWNED_MODEL_TOKEN (32 caractères minimum).

- GET /api/owned-models/status
- GET /api/owned-models
- POST /api/owned-models/train
- POST /api/owned-models/infer

Le corps des requêtes reste soumis à la limite JSON générale du serveur. L'accès aux routes est désactivé (503) tant que le secret n'est pas configuré.

## Stockage

Le stockage utilise des fichiers JSON locaux, des identifiants aléatoires et des sommes SHA-256. La durabilité après redémarrage n'est **pas vérifiée** : elle dépend de la configuration d'un disque persistant de l'hébergeur. Aucun disque, abonnement ou service payant n'est créé par G77.

## Validation attendue

La CI doit réussir les tests du tokenizer, du classificateur, de l'inférence, du stockage et les contrôles globaux. Un succès CI ne prouve pas encore la qualité d'un modèle génératif ni la disponibilité d'un stockage persistant en production.
