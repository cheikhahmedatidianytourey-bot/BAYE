# G79 — Prototype génératif BAYE entraîné depuis zéro

**Statut :** prototype expérimental isolé — ne constitue pas un assistant conversationnel opérationnel.
**Branche :** feature/baye-g79-micro-generative-prototype-2026-12-24
**Dépendances ajoutées :** aucune. Implémentation sur Node.js natif.
**Production :** aucun branchement au chat, aucune route API, aucun changement frontend, aucun déploiement.

## Objectif

Prouver, à petite échelle, une chaîne générative entraînée depuis des paramètres initialisés aléatoirement par BAYE : corpus fourni localement → apprentissage du prochain octet → sauvegarde atomique → rechargement et vérification SHA-256 → génération hors réseau.

## Architecture du prototype

- Modèle neuronal RNN vanilla à un état caché, vocabulaire de 256 octets UTF-8.
- Paramètres initiaux pseudo-aléatoires reproductibles à partir d'une graine explicite.
- Entraînement du prochain octet par rétropropagation temporelle tronquée et descente de gradient.
- Génération autorégressive avec graine, température et nombre maximal d'octets bornés ; la sortie générée est limitée à l'ASCII imprimable.
- Checkpoint JSON local, écriture temporaire atomique, permissions de fichier restrictives et empreinte SHA-256 contrôlée au chargement.

Ce RNN est un banc d'essai volontairement réduit. Il ne réalise ni Transformer, ni raisonnement général, ni dialogue de qualité, ni apprentissage continu. G78 conserve le Transformer decoder-only comme piste à évaluer séparément après mesures.

## Exécution locale

```bash
node server/scripts/train-owned-micro-model.js ./corpus-autorise.txt ./baye-micro-checkpoint.json 20 20261224
node server/scripts/generate-owned-micro-model.js ./baye-micro-checkpoint.json "Bonjour" 80 17
```

Le corpus doit être détenu ou explicitement autorisé, sans données personnelles, secrets, conversations privées ni textes dont les droits sont incertains. Aucun corpus n'est téléchargé ou inclus par ce prototype. Les tests utilisent uniquement un motif synthétique artificiel.

## Limites et garde-fous

- Corpus limité à 10 000 octets UTF-8 et entraînement limité à 20 000 mises à jour cumulées ; prompt limité à 1 024 octets ; génération limitée à 256 octets.
- Taille cachée bornée entre 4 et 32 ; 1 à 100 époques sous le budget total ; taux d'apprentissage borné.
- La génération est volontairement limitée à l'ASCII imprimable : pas d'accents, de wolof/pulaar/bambara ni de support multilingue qualifié. Le tokenizer UTF-8 du prototype ne doit pas être confondu avec une tokenisation linguistique de production.
- Le modèle et ses checkpoints ne sont pas branchés à l'application ; aucune conversation utilisateur n'est entraînée.
- Le test de baisse de perte sur un corpus synthétique prouve seulement que l'algorithme apprend ce motif, pas une compétence linguistique.
- Le contrôle SHA-256 détecte la corruption ; il ne prouve pas l'authenticité contre un attaquant capable de remplacer à la fois le fichier et son hash.
- Pas d'entraînement sur Render, pas de disque persistant configuré, pas de validation Android/hors ligne sur appareil à cette étape.

## Portes de validation G79

1. Initialisation déterministe depuis une graine et paramètres finis.
2. Baisse de perte mesurée sur données artificielles tenues à part du code de production.
3. Génération reproductible avec même graine et paramètres.
4. Sauvegarde, rechargement identique et rejet d'un checkpoint altéré.
5. Tests de bornes et d'entrées invalides.
6. CI verte avant toute proposition d'intégration.

## Décisions interdites à cette étape

Aucun remplacement de primary, aucune intégration Conversation/Studio, aucune suppression du fournisseur de secours, aucune fusion automatique et aucun déploiement. Le statut reste : **prototype local expérimental, non intégré, non qualifié pour répondre aux utilisateurs**.
