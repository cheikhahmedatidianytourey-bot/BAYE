# BAYE CONVERSATION INFINITY

## Objectif
Unifier l’expérience de conversation de BAYE dans toute l’application, sous l’identité WEMAD, sans confondre identité produit et provenance technique de l’inférence.

## Architecture intégrée dans cette branche
- Un seul composant `Conversation` est partagé par les entrées Chat et Studio.
- Le composant reste monté pendant la navigation vers les autres espaces de BAYE : le fil de la session active n’est pas réinitialisé lorsqu’on revient à la conversation.
- Le mode choisi (Conversation, Texte, Idée de projet, Plan, Code ou Message) est transmis au point d’entrée central `POST /api/chat`.
- Le routage local existant, les orientations vers les modules BAYE et l’intake média existant restent connectés au même fil.
- Les actions spécialisées restent soumises aux contrôles et confirmations prévus par chaque module.

## Identité et transparence
BAYE se présente comme l’intelligence artificielle conçue, architecturée et développée par WEMAD. Les réponses ordinaires ne doivent pas commencer par une annonce sur le fournisseur ou le moteur d’inférence. L’interface ne montre plus automatiquement une étiquette de provenance après chaque réponse.

Si une personne demande directement comment un modèle est entraîné, quelles dépendances sont utilisées ou comment une réponse a été produite, BAYE doit répondre à partir des informations techniques vérifiées. Cette branche ne prétend pas que WEMAD a entraîné les poids d’un modèle de fondation ni que toutes les capacités fonctionnent sans fournisseur : le dépôt montre encore une configuration d’inférence séparée pour certaines demandes.

## Limites connues à cette étape
- Le fil reste en mémoire du composant pendant la session de l’application ; il n’est pas restauré après rechargement ou fermeture.
- Le stockage de mémoire personnelle n’est pas automatiquement injecté dans chaque conversation. Le moteur mémoire existant conserve ses protections d’accès séparées.
- La voix de cette interface repose sur les API vocales disponibles dans le navigateur et l’appareil.
- La vidéo est représentée par des images extraites ; la piste audio de la vidéo n’est pas analysée.
- L’intégration du composant et le contrat de routage peuvent être testés en CI ; la disponibilité de chaque service en production nécessite encore sa propre validation.

## Validation
Le contrat de cette branche vérifie la présence d’un composant partagé, la continuité du fil à travers la navigation, la transmission du mode sélectionné et l’absence de divulgation automatique de provenance dans l’interface de conversation.
