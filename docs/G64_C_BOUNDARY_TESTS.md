# G64-C — Contrat de tests de frontières (baseline)

Tests déterministes Node qui vérifient des frontières structurelles minimales observables dans les fichiers UI/Gateway, sans test navigateur ni vérification de comportement en production.

## Vérifications
- Composants UI distincts importés depuis le shell.
- Séparation des emplacements frontend et Gateway.
- Présence des endpoints de modules observés (Academy, Builder, Agent, Conversation).
- Mention de prévalidation Builder sans exécution de code.

## Limites
Ces assertions de présence et motifs ne prouvent ni l'isolation réelle, ni la sécurité, ni l'architecture complète; elles peuvent être sensibles à une refonte des noms/texte. Elles constituent un contrat de baseline, à raffiner avec des tests AST et contrats API. Test non exécuté localement lors de sa création; CI doit confirmer. Aucun runtime, fusion ou déploiement.
