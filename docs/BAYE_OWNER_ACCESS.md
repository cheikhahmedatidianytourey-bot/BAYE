# BAYE OWNER — authentification à deux facteurs

BAYE OWNER utilise désormais deux facteurs obligatoires :
1. un code secret personnel choisi par le propriétaire ;
2. une passkey WebAuthn avec vérification de l’utilisateur par l’authentificateur de l’appareil.

Le code personnel est dérivé avec scrypt et un sel aléatoire dans PostgreSQL. Le serveur ne reçoit jamais de donnée d’empreinte digitale ou de modèle biométrique. Il reçoit uniquement la preuve cryptographique WebAuthn, vérifie la signature, l’origine, le RP ID, le défi et l’indicateur de vérification utilisateur, puis enregistre la clé publique et les métadonnées de la passkey.

> WebAuthn garantit une vérification locale de l’utilisateur (« user verification »), pas le type de geste biométrique. Selon le téléphone et les réglages Android/Samsung, l’appareil peut demander l’empreinte ou utiliser son code/PIN de verrouillage comme solution de secours.

## 1. Déploiement technique requis avant activation

- Utiliser Node.js 24.
- Installer les dépendances de ce dépôt avec `npm install` (ou `npm ci` si le lockfile est présent).
- Appliquer les migrations existantes jusqu’à `server/migrations/031_durable_controlled_task_queue.sql`.
- Appliquer ensuite `server/migrations/032_owner_passkey_security.sql` sur la base PostgreSQL BAYE.
- Exécuter `npm test`, `npm run build` et les tests SQL de migration 032.
- Ne pas lancer l’authentification OWNER sur une base non migrée : les routes renvoient 503 et échouent de manière fermée.

La migration 032 n’est volontairement pas exécutée automatiquement au démarrage du serveur. Elle doit être appliquée par le processus de migration contrôlé.

## 2. Origine WebAuthn approuvée

Par défaut :
- RP ID : `baye-app.onrender.com`
- origine exacte : `https://baye-app.onrender.com`

Les variables optionnelles `BAYE_OWNER_RP_ID` et `BAYE_OWNER_ORIGIN` ne sont nécessaires que si le domaine officiel change. Elles doivent correspondre exactement au domaine réel et à son origine HTTPS. Le serveur ne déduit jamais l’origine du header Host de la requête.

Si `BAYE_ORIGIN` est déjà configuré pour l’interface, `BAYE_OWNER_ORIGIN` utilise cette origine par défaut. Vérifier les valeurs effectives avant tout enrôlement.

## 3. Première activation — une seule fois

La migration initiale doit prouver le contrôle de l’accès OWNER historique déjà configuré. Cette phrase historique n’est pas le nouveau code personnel.

1. Ouvrir le tableau OWNER dans l’application BAYE sur le téléphone Samsung.
2. Sur l’écran « Première activation », saisir la phrase OWNER historique dans le champ sécurisé de l’application. Ne jamais l’envoyer dans une conversation, un ticket ou un fichier.
3. Choisir un nouveau code personnel (8 à 128 octets) et le confirmer dans le tableau OWNER.
4. Lancer l’enregistrement de la passkey et confirmer la vérification demandée par Android/Samsung.
5. Vérifier que l’application affiche la configuration active, puis se connecter avec le nouveau code et la passkey.

L’activation est refusée si la base est déjà initialisée, si la phrase historique ne correspond pas, si la passkey ne prouve pas l’utilisateur, si l’origine/RP ID ne correspondent pas ou si le défi a expiré/rejoué.

Le serveur a besoin de l’ancien vérificateur `BAYE_OWNER_PASSPHRASE_SCRYPT` uniquement pour autoriser cette première migration. Il ne contient pas le nouveau code personnel. Après activation réussie, le nouveau flux de connexion ne lit plus ce vérificateur. Ne le supprimer de Render qu’après confirmation de l’enrôlement et revue de la politique de récupération.

## 4. Connexion et sessions

- `POST /api/owner/login/code` vérifie le code personnel et ne renvoie qu’un jeton de pré-authentification limité à cinq minutes.
- `POST /api/owner/login/options` génère des options WebAuthn pour les appareils actifs.
- `POST /api/owner/login/verify` vérifie l’assertion, le défi à usage unique, la signature, l’origine, le RP ID et la vérification utilisateur obligatoire.
- Une session OWNER complète est créée uniquement après validation des deux facteurs.
- Les sessions complètes expirent après 15 minutes et sont conservées sous forme de hachage dans PostgreSQL.
- Les défis et pré-authentifications sont également persistants et expirent ; ils ne peuvent être consommés qu’une fois.
- Les échecs répétés du code déclenchent un verrouillage temporaire enregistré dans PostgreSQL.
- Le mécanisme historique de session par phrase seule est désactivé et n’est plus exposé par l’API.

## 5. Purge des données temporaires

Le magasin OWNER exécute une purge opportuniste et bornée, sans service cron ni service Render supplémentaire :
- au maximum une exécution par minute et par instance, déclenchée par la consultation de l’état OWNER, une tentative de connexion ou la création d’un défi ;
- au maximum 250 pré-authentifications et 250 défis supprimés par passage ;
- les éléments expirés sont supprimés ; les éléments consommés sont conservés 24 heures, puis supprimés ;
- si la purge échoue, elle ne bloque pas l’authentification ; un passage ultérieur réessaie ;
- les sessions OWNER (jetons uniquement hachés) ne sont pas purgées automatiquement par cette règle. Leur durée de conservation devra faire l’objet d’une décision distincte.

La purge ne supprime jamais les clés de passkey actives, les comptes OWNER ni les événements d’audit.

## 6. Appareils, code et révocation

Depuis le tableau OWNER :
- Enregistrer un deuxième appareil de secours avant de révoquer le téléphone principal.
- Révoquer un appareil perdu : ses sessions liées sont invalidées.
- Le dernier appareil actif ne peut pas être révoqué par le parcours courant.
- Changer le code exige une session OWNER valide et le code actuel ; le changement invalide toutes les sessions OWNER ouvertes.
- Fermer la session révoque le jeton côté serveur.

La récupération après perte de tous les appareils n’est pas un contournement automatique. Aucun mécanisme « code seul » ne doit rétablir l’accès. Une récupération distincte nécessitera une procédure d’identité/propriété vérifiable et auditée.

## 7. Données conservées et garanties

PostgreSQL conserve uniquement :
- le sel et le dérivé scrypt du code secret ;
- l’identifiant et la clé publique de chaque passkey ;
- le compteur WebAuthn, les transports et les métadonnées de l’appareil ;
- les défis, pré-authentifications, sessions hachées, états de révocation et événements d’audit.

Aucune empreinte, image biométrique, gabarit biométrique ou code PIN n’est stocké par BAYE.

Cette conception apporte une authentification forte et des contrôles vérifiables, mais aucune application ne peut garantir une « sécurité absolue ». La fermeture complète exige aussi les tests réels sur le Samsung cible, la validation du domaine de production, l’application contrôlée de la migration et l’exercice de la procédure de secours.

## 8. Tests cryptographiques WebAuthn isolés

Le fichier `tests/owner-security.webauthn-crypto.test.js` complète le test d’intégration PostgreSQL avec un authentificateur logiciel de test :
- une paire de clés ECDSA P-256 est générée localement pour le test ;
- l’enrôlement construit une attestation WebAuthn `none` et une clé publique COSE ;
- les assertions d’authentification sont signées avec la vraie clé privée de test ;
- le magasin utilise les fonctions réelles de `@simplewebauthn/server` (aucun adaptateur WebAuthn simulé) ;
- le test vérifie le rejet d’un défi incorrect, d’une signature altérée, d’une origine non autorisée et d’un compteur rejoué, puis la création d’une session après une assertion valide.

Ce test valide l’intégration cryptographique du vérificateur serveur avec des clés générées pour le test. Il ne simule pas le capteur biométrique Samsung, ne vérifie pas Android BiometricPrompt/passkey sur le téléphone physique et ne remplace pas l’essai matériel sur le domaine réel. Les clés privées de test sont éphémères et ne sont jamais utilisées en production.
