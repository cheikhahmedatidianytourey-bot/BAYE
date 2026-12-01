# G64-B — Carte des modules et frontières

**Audit statique ciblé** des composants visibles dans les fichiers consultés. Cette carte est indicative et ne remplace pas l'inventaire complet des routes, imports, dépendances et tests.

## Modules UI et responsabilités observées

| Module | Fichier | Flux observé | Limite / frontière à formaliser |
|---|---|---|---|
| Shell/navigation, Accueil, Studio, Chat, Motion, Outils, Profil | `src/App.jsx` | États/navigation et requêtes vers Gateway; composants Academy, Builder, Agent, Conversation importés | Shell et plusieurs parcours restent concentrés dans un même composant; séparer progressivement shell, routes et services |
| Academy | `src/Academy.jsx` | Résolution pédagogique ou recherche via routes API dédiées; états propres | Contrat de module et gestion API partagés à formaliser |
| Builder | `src/AppBuilder.jsx` | Génération de manifeste `/api/projects/generate`, prévalidation `/api/projects/build-test`; pas d'exécution du code dans le parcours observé | Délimiter édition, validation et futur sandbox; aucun sandbox réel confirmé |
| Agent | `src/Agent.jsx` | `/api/agent`; plan et résultat; validation de champs | Limites de mission, permissions, état et contrat à expliciter |
| Conversation | `src/Conversation.jsx` | `/api/chat`; historique borné côté UI; voix et lecture | Contrat de conversation, état et service réseau à partager avec shell |
| Studio | `src/App.jsx` | `/api/generate` et évaluateur de réponse dans le chemin observé | UI feedback et évaluation à découpler; qualité heuristique ne constitue pas validation sémantique |
| Motion | `src/App.jsx` | Parcours média visible dans le shell; API serveur et adapters média présents | Inventaire route/contrat/provider à compléter; état de disponibilité et de coût à normaliser |

## Flux frontend-Gateway

- Les modules UI construisent des requêtes HTTP vers la Gateway; plusieurs composants contiennent une constante API ou reçoivent une adresse API.
- La Gateway centralise des contrôles middleware et importe des services/Core, adaptateurs et routeurs.
- L'audit ne démontre pas une couche client partagée (typed client, contrats générés, gestion uniforme d'erreurs et d'authentification) dans tous les parcours.

## Proposition de frontières à introduire progressivement

1. **App shell** : navigation, layout, tokens visuels, notifications et état de session.
2. **Module UI** : composants, contrôles et états spécifiques, sans appels réseau dispersés.
3. **Service client** : clients API par domaine avec timeout, erreurs normalisées et validation de réponse.
4. **Contrat domaine** : schémas request/response versionnés et tests contractuels.
5. **Gateway route** : validation, permissions, quotas, orchestration, réponses standard.
6. **Core/runtime** : interfaces métier et adapters; pas de dépendance UI.

## Migration incrémentale proposée

- G64-C : tests de frontières d'architecture et conventions de contrat.
- G64-D : extraire la navigation/shell et les tokens sans changer le comportement fonctionnel.
- G64-E : introduire un client API commun, migrer un module à la fois, tests contractuels.
- G64-F : registre des modules/capacités et états de disponibilité vérifiables.

## Limites

Cette carte est fondée sur les fichiers consultés, pas sur une analyse automatisée complète des imports, de toutes les routes ou des parcours exécutés. Aucun test runtime, test navigateur, performance mobile, état de déploiement ou sandbox n'est affirmé. Aucune modification de runtime, fusion ou déploiement dans ce PR.
