# BAYE OWNER — journal d'audit

## Endpoint

`GET /api/owner/audit?page=1&pageSize=25`

- Réservé au jeton OWNER; les jetons administrateur ne sont pas acceptés sur cette route.
- Pagination: `page` de 1 à 100 000; `pageSize` de 1 à 100.
- Filtres exacts facultatifs: `actorId`, `action`, `targetType`.
- Réponse limitée aux métadonnées d'événement: identifiant, acteur, rôle, action, cible, request ID et date.
- Les colonnes `before_data` et `after_data` ne sont jamais renvoyées par cette API afin d'éviter d'exposer des secrets ou des données personnelles contenues dans les instantanés.
- Les erreurs de base de données échouent en mode fermé; les réponses API portent `Cache-Control: no-store`.

La table PostgreSQL est append-only contre les mutations SQL ordinaires via ses triggers, mais un superutilisateur PostgreSQL peut toujours contourner ces protections. Ce journal ne doit donc pas être présenté comme inviolable face à l'administrateur de la base.

## Limites

Cette première vue ne fournit pas encore d'export, de recherche plein texte, de conservation/rétention configurable ni d'accès administrateur malgré la permission `audit:read`. L'accès admin reste volontairement désactivé sur cet endpoint jusqu'à la définition d'un périmètre de consultation adapté.
