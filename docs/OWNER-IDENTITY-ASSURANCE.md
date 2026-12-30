# BAYE OWNER — exigences d'assurance d'identité

## Statut

Ce document définit les contrôles exigés pour BAYE OWNER. Il ne certifie pas qu'ils sont tous implémentés. Tant qu'un contrôle est marqué « non implémenté / non vérifié », il ne doit pas être présenté comme opérationnel et ne peut pas autoriser une récupération OWNER.

## Contrôles d'accès

1. **Secret OWNER** — secret d'amorçage conservé côté serveur sous forme de hash; jamais dans le dépôt, les journaux, les captures d'écran ou le navigateur persistant. Il ne suffit pas à ouvrir les routes de données protégées.
2. **Vérification locale Android** — WebAuthn avec `userVerification: required` et authentificateur de plateforme. Android peut satisfaire cette demande par biométrie ou par le code de déverrouillage de l'appareil. Le serveur reçoit un résultat de vérification locale; il ne reçoit ni le PIN, ni les données biométriques, et ne peut pas prouver lequel des deux mécanismes Android a été utilisé. Ces deux options ne doivent donc pas être décrites comme deux facteurs indépendants garantis.
3. **Identité civile** — la CNI du titulaire, recto et verso, est exigée uniquement dans une procédure de vérification d'identité explicitement approuvée et contrôlée. Aucune route d'upload, de lecture ou de stockage des photos de CNI n'est autorisée par le présent changement. Aucun document réel ne doit être commité dans GitHub, envoyé dans les journaux ou collé dans une conversation.
4. **Récupération** — la CNI seule ne doit jamais réinitialiser le secret, enrôler une nouvelle passkey ou ouvrir une session. Une récupération devra être définie séparément, avec contrôle indépendant de l'identité, journalisation, approbation humaine, notification au propriétaire, délai de sécurité et révocation des anciennes sessions/credentials.

## Exigences de traitement de la CNI avant toute implémentation

- Déterminer une base légale, les obligations locales applicables et les durées de conservation avant de collecter une pièce d'identité.
- Minimiser les données : ne pas conserver les images si une vérification ponctuelle et une preuve de contrôle moins intrusive suffisent.
- Si la conservation est indispensable : chiffrement fort côté serveur, clés séparées du stockage, contrôle d'accès strict, audit sans contenu ni numéro de document, suppression vérifiable et sauvegardes avec durée de vie définie.
- Refuser les fichiers non conformes, incomplets, illisibles ou incohérents; ne pas prétendre qu'un OCR ou une comparaison faciale prouve à lui seul l'identité.
- Ne jamais afficher les photos dans le tableau de bord courant ni les exposer à des administrateurs ordinaires.

## Conditions de mise en service

- `BAYE_OWNER_ID` doit être explicitement configuré et validé; aucune identité propriétaire par défaut n'est admise.
- Les migrations requises doivent être appliquées après revue et sauvegarde, jamais automatiquement au démarrage.
- Les limitations de tentatives doivent être partagées entre instances et persistantes avant exposition de l'authentification OWNER en production.
- La récupération, la révocation/remplacement de passkeys et les essais Android réels doivent être validés avant de déclarer le dispositif complet.
- Aucun merge ni déploiement n'est couvert par ce document.
