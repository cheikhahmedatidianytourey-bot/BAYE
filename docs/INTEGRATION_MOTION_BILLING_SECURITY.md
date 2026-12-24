# Intégration sécurité Motion et Billing — PR #284

## Portée et état

Cette branche consolide la sécurité des générations vidéo, les abonnements vérifiés et la propriété des tâches Motion. Les changements restent isolés dans la PR #284. Aucune modification de `main`, de Render ou de la production n'est autorisée par ce document.

Statuts utilisés :
- **Implémenté et testé en CI** : code et tests automatisés présents dans cette branche.
- **Dépendant fournisseur / non vérifié** : nécessite un service ou un compte externe réel.
- **Non déployé** : migrations et code non appliqués à Render.

## Contrôle d'abonnement et d'accès

- Le plan effectif est résolu côté serveur à partir d'un abonnement actif, dans sa période de validité, lié à un plan de catalogue actif et à une transaction réussie et vérifiée.
- La transaction doit avoir été vérifiée pendant la période de facturation courante (`verified_at >= current_period_start`), en plus de correspondre exactement au montant et à la devise de l'instantané tarifaire de l'abonnement.
- Une session BAYE valide est obligatoire pour soumettre une vidéo et consulter ses tâches.
- Les plans FREE et PLUS ne disposent pas du quota vidéo; les plans PRO et ULTRA sont soumis à leurs quotas configurés.
- Le parcours de génération d'image reste distinct et ses contrôles de quota sont conservés.

## Registre des tâches et propriété

- La migration `032_media_job_ownership.sql` crée le registre PostgreSQL des tâches vidéo et lie chaque tâche à son compte propriétaire.
- Le navigateur utilise l'identifiant interne BAYE; l'identifiant fal.ai est conservé côté serveur.
- La consultation du statut vérifie l'appartenance du job au compte authentifié avant toute interrogation distante.
- Un job sans identifiant fournisseur retourne son état local, y compris `unknown`, sans appel fournisseur. Cette lecture locale reste disponible même si la clé fal.ai n'est pas configurée.
- Un job avec identifiant fournisseur nécessite la configuration fal.ai pour consulter son état distant.
- Un état de file fal `COMPLETED` ne suffit pas à prouver le succès : fal utilise aussi cet état pour les exécutions échouées ou annulées. BAYE ne passe le job à `completed` qu'après récupération HTTP réussie du résultat. Si le résultat ne peut pas être récupéré, BAYE conserve un état prudent `unknown` (sauf état terminal déjà établi) et ne présente pas la vidéo comme disponible.
- `GET /api/media/jobs` retourne uniquement les tâches du compte authentifié, les plus récentes d'abord, avec une limite bornée de 1 à 50 et sans exposer l'identifiant fournisseur.
- L'interface « Historique des tâches vidéo » permet de recharger et sélectionner les tâches; elle ne soumet aucune génération automatiquement.

## Cycle de vie et quotas

- Les transitions d'état sont encadrées pour empêcher qu'un ancien état remplace un état terminal. La route de statut renvoie l'état effectivement persisté par BAYE; un retour fournisseur périmé ne peut pas faire régresser un job `completed` ou `failed`.
- Après le début d'une soumission fournisseur, un timeout, une perte de réponse, un identifiant fournisseur manquant ou une liaison impossible produit un état local `unknown`; le quota est conservé.
- Un refus HTTP client définitif (hors timeout HTTP 408) marque le job `failed` et autorise le remboursement contrôlé du quota.
- Une réponse HTTP 408 ou 5xx est traitée comme ambiguë (`unknown`): le quota reste réservé, car le fournisseur peut avoir accepté la tâche avant l'erreur.
- Une erreur avant le début de l'appel fournisseur marque le job en échec et libère le quota réservé.
- Une réponse ambiguë n'est jamais présentée comme une génération confirmée.

## Idempotence des soumissions

La migration `033_media_job_idempotency.sql` ajoute une clé d'idempotence par compte, une empreinte SHA-256 du contenu et un marqueur de remboursement unique. La migration `034_media_job_period_month.sql` enregistre le mois UTC exact de réservation sur chaque tâche.

- Chaque soumission vidéo doit inclure une clé `Idempotency-Key` au format UUID v4.
- La réservation du job et l'incrément du quota vidéo sont effectués dans une transaction PostgreSQL.
- Une même clé et un même contenu retrouvent le job existant sans nouvelle consommation de quota ni nouvel appel fal.ai.
- Une même clé réutilisée avec un contenu différent retourne HTTP 409.
- Les requêtes simultanées avec la même clé convergent vers une réservation unique dans les tests.
- L'interface persiste temporairement la clé UUID v4 dans `sessionStorage` avant l'envoi; elle est restaurée après un rechargement du même onglet et supprimée après une réponse définitive. En cas de timeout, perte de réponse ou état `unknown`, la clé est conservée pour permettre une répétition idempotente. Le stockage échoue de manière fermée si `sessionStorage` n'est pas disponible. La clé n'est pas conservée après fermeture de la session d'onglet.
- Le remboursement du quota est protégé par le marqueur `quota_refunded`, afin d'éviter un double remboursement.
- Le remboursement utilise `period_month` enregistré lors de la réservation, et non un recalcul à partir de `created_at`; les réservations et remboursements ciblent ainsi exactement la même période UTC.
- Si une consultation concurrente fait passer une tâche `submitting` à `unknown` avant que la réponse initiale de fal.ai soit rattachée, l'identifiant fournisseur peut encore être enregistré tant que le job appartient au compte, reste `submitting` ou `unknown`, et ne possède pas d'identifiant contradictoire. Un rattachement tardif conserve `unknown` : il ne prétend pas que le fournisseur a confirmé un état `queued`.
- Les tests du store simulent deux remboursements concurrents et vérifient qu'un seul décrémente le registre d'usage.

**Limite fournisseur :** l'idempotence est testée côté BAYE pour une clé identique. Elle ne prouve pas exactement une exécution chez fal.ai après perte réseau si le client perd sa clé ou crée une nouvelle clé. La documentation fal permet le statut et le résultat uniquement à partir du `request_id`; elle ne documente pas de recherche d'une demande par empreinte de prompt ou identifiant BAYE. Un webhook signé peut aider à récupérer un `request_id` perdu après acceptation, mais son endpoint, la vérification ED25519/JWKS, la liaison au job et l'idempotence des livraisons ne sont pas encore implémentés. Aucun job `unknown` sans identifiant fournisseur n'est donc automatiquement réconcilié dans cette PR.

## Preuves automatisées

Les tests couvrent notamment :
- résolution du plan, statut d'abonnement, dates, paiement vérifié dans la période courante, montant et devise; les paiements vérifiés avant le début de la période courante sont refusés;
- authentification anonyme/session invalide (401), FREE/PLUS (429), PRO/ULTRA avec données de paiement synthétiques;
- propriété des jobs et refus d'accès inter-comptes (404);
- quotas vidéo épuisés sans appel fournisseur;
- non-régression du chemin image;
- refus HTTP client explicite, timeout réseau, réponse HTTP 5xx ambiguë avec quota conservé, réponse sans identifiant exploitable et job resté `submitting`;
- transitions monotones, protection des états terminaux et refus des statuts fournisseur périmés qui contredisent `completed` ou `failed`;
- course entre soumission et consultation : si le job devient `unknown` avant l'arrivée du `request_id`, rattachement tardif de cet identifiant sans régression ni remplacement d'un identifiant déjà enregistré;
- historique filtré par propriétaire, limite maximale et absence d'exposition de l'identifiant fournisseur;
- répétition identique, conflit d'empreinte, concurrence avec même clé et consommation unique du quota;
- persistance du mois UTC de réservation, remboursement dans cette période exacte et non-double remboursement concurrent;
- contrainte SQL `period_month DATE NOT NULL` avec valeur par défaut UTC.

fal.ai et Cloudflare sont simulés dans les tests. Aucun appel externe réel ni dépense n'est nécessaire pour ces preuves.

## Migrations et livraison

- Les migrations 032, 033 et 034 doivent être exécutées dans cet ordre.
- Les migrations 032, 033 et 034 sont exécutées et vérifiées uniquement dans la base PostgreSQL jetable du workflow CI.
- Elles ne sont pas appliquées sur Render en production.
- Aucun checkout ni webhook Wave/Orange Money n'est activé; les paiements réels restent indisponibles.
- Le parcours OWNER n'est pas pris en charge dans cette version.
- Aucun appel fal.ai ou Cloudflare réel, aucune dépense, aucune modification Render, aucun déploiement et aucune fusion ne sont réalisés dans cette étape.

## Validations restantes

1. Revue humaine du diff et des contrôles d'accès.
2. Validation de concurrence réelle et tests de bout en bout sur un environnement contrôlé.
3. Étude de la réconciliation distante et du support éventuel d'idempotence par fal.ai.
5. Intégration et vérification des paiements réels Wave/Orange Money.
6. Plan de migration contrôlée, puis validation de production avec autorisations explicites.

La PR doit rester en brouillon jusqu'à la fin de la revue et à l'approbation explicite des étapes de livraison. Ne pas fusionner, déployer ou appliquer de migration de production sur la seule base des tests CI.
