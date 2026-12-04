# Intégration BAYE–GIGUÉK

## État

L'adaptateur serveur prépare une première intégration limitée à deux parcours texte : Studio `POST /api/generate` (un appel) et Agent `POST /api/agent` (plan puis résultat, deux appels). Conversation, Academy, Motion et le générateur de projets ne sont pas encore raccordés. Le routage reste **désactivé par défaut** : tant que `BAYE_GIGUK_ENABLED` n'est pas exactement égal à `true`, BAYE conserve son moteur actuel.

## Configuration Render (backend BAYE uniquement)

Définir les variables suivantes dans le service Gateway BAYE :

- `BAYE_GIGUK_ENABLED=true` pour activer explicitement le routage GIGUÉK.
- `GIGUK_BASE_URL=https://<hôte-du-service-giguek>`
- `GIGUK_API_KEY=<clé-serveur-forte-et-aléatoire-de-32-caractères-minimum>`
- `GIGUK_TIMEOUT_MS=90000` (facultatif, borné entre 1 000 et 120 000 ms).

Ne jamais placer `GIGUK_API_KEY` dans le frontend, Vite, un fichier commité, une URL ou les journaux. Ne pas configurer ces valeurs avant que le service GIGUÉK soit déployé et que ses endpoints `/health` et `/ready` aient été vérifiés.

## Comportement

- BAYE garde les contrats de réponse de `/api/generate` et `/api/agent`.
- Le parcours Agent conserve son format `plan` + `result` et son quota Agent ; les deux appels GIGUÉK sont séquentiels et bornés.
- Le backend BAYE appelle `POST /giguk/run` avec authentification Bearer.
- Le type de tâche est dérivé du type de création BAYE : code, analyse, plan ou général.
- Les limites de génération et le quota texte BAYE restent appliqués par la route existante.
- L'adaptateur exige HTTPS en production, refuse les clés trop courtes, borne la réponse à 1 Mio et n'effectue aucun retry automatique.
- Les erreurs GIGUÉK sont traduites en réponses HTTP contrôlées ; aucune information de clé n'est renvoyée.
- Le screening qualité BAYE et le contrôle structurel sont conservés. Ils ne constituent pas une preuve de vérité sémantique.

## Activation progressive

1. Fusionner cette PR après CI et revue.
2. Fusionner et déployer d'abord GIGUÉK PR #1 (fondation/API), seule nécessaire à `POST /giguk/run`, puis vérifier `/health` et `/ready`. Les PR #2 et #3 ajoutent les missions durables et le worker : elles sont facultatives pour cette première intégration et doivent attendre une validation PostgreSQL dédiée.
3. Configurer les variables secrètes uniquement dans Render.
4. Activer le routage sur un créneau de test et vérifier les erreurs, quotas, latences et logs.
5. Désactiver immédiatement `BAYE_GIGUK_ENABLED` si les contrôles échouent : BAYE revient alors à son moteur actuel.

Les missions durables GIGUÉK et son worker ne sont pas activés par cette intégration. Le worker doit rester désactivé tant que PostgreSQL, l'idempotence des effets externes et la reprise après panne ne sont pas validés en conditions réelles.
