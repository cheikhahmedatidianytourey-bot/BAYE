# Intégration BAYE — sécurité Motion et abonnements

## Statut

Spécification de consolidation sur la branche `integration/motion-billing-security-2026-12-24`.
Cette branche part du commit `5698b20d1cd12e1f6de2f34e64666b1428681808`.
Aucun changement de `main`, aucune migration appliquée, aucun secret Render modifié, aucun paiement ni appel fournisseur effectué.

## Constat vérifié sur la base de production

- Les tables de facturation de la migration 028 existent dans la base Render `BAYE-DB`.
- La base contient actuellement un compte, au plan `free`.
- Aucune ligne d'abonnement et aucune transaction de paiement ne sont présentes.
- Le catalogue API annonce encore `billing: disabled`; les adaptateurs de paiement réels ne sont pas configurés.
- Les prix Sénégal XOF présents dans la migration 028 sont explicitement provisoires.

## Blocages Motion constatés sur main

1. `POST /api/media/generate` et `GET /api/media/status` ne sont pas protégés par une authentification de compte ou OWNER sur `main`.
2. Le quota de génération est appliqué, mais l'identifiant de demande vidéo fournisseur n'est pas lié durablement à un compte BAYE.
3. Le suivi utilise un `request_id` fourni par le client sans contrôle d'appartenance à un compte.
4. La PR #281 ajoute une protection OWNER-only pour générer/suivre, ce qui bloque les comptes abonnés ordinaires et ne prouve pas l'appartenance d'un job.
5. La PR #282 transmet la session de compte uniquement à la génération; elle ne corrige pas le suivi, le contrôle serveur, ni l'attribution du plan. Les deux PR restent non fusionnées et ne doivent pas être fusionnées séparément.

## Contrat cible Motion

- Authentifier soit le propriétaire via le mécanisme OWNER existant, soit un compte BAYE via une session valide; ne jamais accepter une requête anonyme pour la vidéo.
- Pour un compte, charger le plan effectif depuis une source serveur autoritaire et vérifier une souscription active et non expirée. Le client ne choisit jamais son plan.
- Refuser FREE et PLUS pour la vidéo; appliquer les quotas PRO/ULTRA côté serveur avec consommation atomique et remboursement du quota en cas d'échec de soumission.
- Enregistrer avant de répondre une demande média avec un identifiant interne BAYE, le propriétaire (compte ou OWNER), le fournisseur, l'identifiant fournisseur, le modèle, le statut et les horodatages.
- Le suivi et l'annulation doivent résoudre l'identifiant interne, réauthentifier l'appelant et vérifier l'appartenance avant tout appel fournisseur. Ne jamais interroger le fournisseur sur un identifiant arbitraire fourni par le client.
- Conserver la limite anti-abus, les délais, la validation des URL et la rédaction des erreurs. Ne jamais exposer les clés fournisseur.
- Tests obligatoires: anonyme, session invalide, FREE, PLUS, PRO, ULTRA, OWNER, quota épuisé, job d'un autre compte, identifiant inconnu, rejeu, fournisseur indisponible, échec après consommation et non-régression image.

## Contrat cible Paiements / abonnements

- Garder les adaptateurs Wave et Orange Money isolés derrière une interface fournisseur; ne pas inventer d'URL, de signature, de champs webhook ou de protocole non confirmés par leur documentation et l'accès marchand.
- Créer une commande de paiement côté serveur liée à un compte, un plan, un prix, un pays, une devise et une clé d'idempotence.
- À la réception d'un événement, authentifier la source selon le mécanisme officiel du fournisseur; vérifier l'identifiant marchand, la référence de commande, le montant exact, la devise, le compte, le plan, l'état final et la cohérence temporelle.
- Protéger contre rejeu et doublons avec contraintes uniques et transaction SQL atomique.
- Activer ou prolonger l'abonnement uniquement après vérification serveur réussie; journaliser les transitions et garder une piste d'audit.
- Prévoir échec, expiration, remboursement, annulation, réconciliation et événements reçus dans le désordre.
- Tant que Wave n'a pas accordé l'accès API et qu'Orange Money Web Payment n'est pas contractualisé/configuré, afficher ces moyens comme en attente et garder le paiement réel désactivé.

## Séquence de réalisation

1. Implémenter le registre durable des jobs média et les contrôles d'accès unifiés; ajouter des tests d'intégration.
2. Ajouter une résolution serveur du plan effectif et l'application atomique des quotas à partir d'abonnements actifs vérifiés.
3. Définir les adaptateurs de paiement sur la base des contrats officiels obtenus; ajouter des tests de contrat simulés, sans appels réels.
4. Exécuter CI et tests négatifs/non-régression; faire une revue du diff avant toute demande de fusion.
5. N'effectuer aucune migration de production, activation de secret, fusion ou mise en production sans autorisation explicite et validation préalable.

## Conditions de sortie

La consolidation ne sera pas déclarée opérationnelle tant que les tests d'accès Motion, les tests de cycle de vie abonnement/paiement et la vérification de propriété des jobs ne passent pas. Une intégration de paiement simulée n'est pas une preuve d'encaissement réel.

## Précision après revue approfondie de `server/index.js`

- La route de génération est enveloppée par `enforceFreeQuota`: les requêtes sans session utilisent un compteur gratuit en mémoire indexé par IP. Le quota vidéo FREE étant nul, elles sont refusées par ce chemin; il ne s'agit toutefois pas d'une authentification.
- Les requêtes avec un Bearer valide sont authentifiées et leur quota est consommé depuis `baye_usage_ledger`, mais le plan est directement lu depuis `baye_accounts.plan_id`. Ce mécanisme ne prouve pas qu'un abonnement correspondant est actif, payé et non expiré.
- La route de statut reste sans authentification de compte et utilise le `request_id` reçu du client pour interroger directement fal.ai. Elle ne vérifie donc aucune appartenance.
- Conséquence: la correction doit exiger une identité authentifiée pour la génération vidéo et le statut, résoudre un plan effectif depuis l'état d'abonnement serveur, et lier chaque job à son propriétaire avant toute interrogation fournisseur. Le comportement image existant doit être conservé et testé séparément.
## Revue de sécurité — corrections complémentaires (24 décembre 2026)

- Le plan effectif exige désormais un plan de catalogue actif (baye_billing_plans.active = TRUE) et une transaction succeeded vérifiée dont le montant et la devise correspondent exactement à l'instantané tarifaire de l'abonnement (amount_minor = price_amount_minor, currency = currency). Une vérification future est rejetée.
- Les identifiants de compte sont validés comme UUID canoniques avant interrogation SQL.
- Pour une soumission vidéo, le quota est conservé après le début de l'appel fournisseur lorsque son résultat est ambigu (timeout, perte réseau, réponse acceptée mais identifiant ou liaison du job inexploitable). Ces cas sont enregistrés et retournés avec le statut local `unknown` et l'identifiant BAYE; le quota n'est remboursé que si le fournisseur retourne explicitement un refus HTTP.
- Le périmètre implémenté de cette PR est limité aux comptes BAYE authentifiés par session. Le parcours OWNER n'est pas pris en charge dans cette version : il nécessitera un modèle de propriétaire distinct et des tests d'autorisation dédiés avant activation.
- La migration 032 est appliquée et vérifiée uniquement dans la base PostgreSQL jetable du workflow CI. Elle n'a pas été appliquée à la base Render de production.
- Les tests couvrent la résolution du plan au niveau du store, les contraintes SQL et les routes HTTP Express dans `server/motion-http-security.test.js`. La matrice vérifie anonyme/session invalide (401), FREE/PLUS (refus quota 429), PRO/ULTRA avec abonnements et paiements de test vérifiés (202), lecture propriétaire et refus inter-comptes (404) avant tout appel de statut fournisseur.
- Les scénarios de cycle de soumission sont simulés: refus HTTP explicite (job `failed` et quota remboursé), timeout réseau (job `unknown`, quota conservé et identifiant BAYE retourné), réponse acceptée sans identifiant fournisseur exploitable (job `unknown`, quota conservé) et job local resté `submitting` après interruption (reclassé `unknown` à la lecture). Le statut `unknown` n'entraîne aucun appel fournisseur arbitraire. L'interface conserve l'identifiant BAYE retourné dans le cas ambigu afin que le compte puisse consulter l'état local.
- Les fournisseurs fal.ai et Cloudflare sont simulés par un `fetch` local au test; aucun appel réseau réel ni dépense n'est effectué. Le test HTTP confirme aussi que les quotas vidéo PRO (20) et ULTRA (100) épuisés sont refusés en 429 avant tout appel fal.ai.
- La non-régression image est vérifiée dans la même route HTTP: une génération image PRO reste possible lorsque le quota vidéo est épuisé; le chemin image contacte uniquement le mock Cloudflare, retourne une image au format data URI et n'appelle pas fal.ai. Le quota image PRO épuisé (100) est ensuite refusé en 429 avant tout appel Cloudflare.
- Sur le commit `5d562ac875e3f8f0b09674dd018dec51fd82e4c4`, `BAYE Core Tests #509` a réussi avec 389 tests, 0 échec et 0 test ignoré; `BAYE CI #293` et `#671` ainsi que `BAYE dependency audit #484` sont également réussis.
- Limite importante: le statut `unknown` rend l'incertitude visible et permet de relire l'état local, mais BAYE ne dispose pas encore d'une réconciliation automatique avec fal.ai lorsqu'aucun identifiant fournisseur n'a été enregistré. Il n'existe pas non plus de clé d'idempotence client/serveur prouvée pour dédupliquer une nouvelle soumission après perte de réponse. Ne pas relancer automatiquement ces jobs; une procédure de rapprochement support ou un contrat fournisseur d'idempotence/récupération est requis.
- Restent hors preuve: parcours OWNER, webhooks/checkout réels, appels fal.ai/Cloudflare réels, réconciliation distante et déduplication des soumissions en conditions réelles. La migration 032 reste uniquement dans la base CI jetable.


## Complément — récupération des jobs vidéo (branche PR #284)

- Le registre expose désormais une lecture des 20 jobs vidéo récents du compte authentifié, avec une limite serveur comprise entre 1 et 50.
- La requête SQL filtre exclusivement par `account_id` et ordonne les résultats par date de création décroissante.
- La route `GET /api/media/jobs` exige une session BAYE et ne retourne que l'identifiant interne BAYE, le type, le statut, le modèle et les horodatages. L'identifiant fournisseur n'est jamais exposé.
- La consultation de cette liste ne contacte aucun fournisseur. L'interface Motion permet de recharger cette liste et de sélectionner un job pour consulter son statut.
- Des tests unitaires et HTTP couvrent le filtrage propriétaire, la limite maximale, l'absence d'exposition de l'identifiant fournisseur et l'absence d'appel fournisseur pendant la lecture.
- Ces ajouts sont en attente de validation CI sur le commit `0c217645b39e7565a34774c96c4ac027ea163edc`.
- L'idempotence de soumission (clé unique, empreinte de payload, concurrence et absence de double appel fournisseur) n'est pas encore implémentée ni prouvée. La liste des jobs récents améliore la récupération après perte de réponse, mais ne doit jamais déclencher une nouvelle soumission automatiquement.


## Complément — idempotence des soumissions Motion (branche PR #284)

- La génération vidéo exige désormais un en-tête `Idempotency-Key` au format UUID v4. L'interface crée une clé pour une tentative et la conserve en mémoire tant qu'aucune réponse HTTP n'a été reçue; une erreur réseau sans réponse conserve donc la même clé pour la nouvelle tentative dans la session de page.
- La migration `033_media_job_idempotency.sql` ajoute une clé par compte, l'empreinte SHA-256 du contenu normalisé et un marqueur de remboursement unique. Elle est exécutée uniquement dans la base PostgreSQL jetable du workflow CI; elle n'a pas été appliquée sur Render.
- La réservation du job et l'incrément du quota vidéo sont réalisés dans une transaction PostgreSQL. La contrainte unique `(account_id, idempotency_key)` sérialise les requêtes concurrentes; une même clé et un même contenu retrouvent le job existant sans nouveau quota ni nouvel appel fal.ai.
- Une même clé associée à un contenu différent retourne HTTP 409. Une demande sans clé UUID v4 retourne HTTP 400. Les comptes FREE/PLUS restent refusés avant réservation; les quotas PRO/ULTRA sont vérifiés dans la transaction.
- Un refus HTTP explicite du fournisseur marque le job `failed` et le quota est remboursé une seule fois grâce au marqueur `quota_refunded`. Après le début de l'appel fournisseur, un résultat ambigu conserve le quota et le job reste `unknown`; aucun retry automatique n'est effectué.
- Les tests HTTP couvrent le retry identique, le conflit d'empreinte, deux soumissions concurrentes avec la même clé, l'unicité du job et de l'appel fournisseur simulé, et la consommation unique du quota. Les fournisseurs restent simulés: aucun appel fal.ai réel ni coût n'est déclenché.
- Limite: l'idempotence prouvée est celle du côté BAYE pour une clé identique. Elle ne garantit pas exactement un appel fournisseur après perte réseau si le client perd sa clé (par exemple rechargement de page) ou crée volontairement une nouvelle clé. La prise en charge d'une clé d'idempotence ou d'une réconciliation par fal.ai n'est pas présumée et reste à vérifier séparément.
- La migration 033 est CI-only. Aucune migration de production, activation fournisseur, publication, fusion ou mise en production n'a été effectuée.
