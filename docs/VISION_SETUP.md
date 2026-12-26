# Configuration contrôlée de BAYE Vision

## Statut

Ce document ne signifie pas que Vision est activé. Le moteur reste bloqué tant que chaque condition ci-dessous n'a pas été vérifiée. Aucun changement de Render n'est effectué par ce document.

## Moteur séparé

- Conversation texte : conserve le moteur BAYE défini par `AI_MODEL`.
- Analyse d'images : utilise uniquement `@cf/meta/llama-3.2-11b-vision-instruct` via Cloudflare Workers AI.
- Le point d'entrée REST direct Cloudflare reçoit les messages texte dans `messages` et une image à la fois dans le champ de premier niveau `image`.
- Lorsque plusieurs visuels sont joints, BAYE compose localement une planche numérotée unique (jusqu'à cinq visuels) avant l'envoi. Une seule image et une seule requête Cloudflare sont donc utilisées pour un message.
- Vidéo : le navigateur extrait au plus cinq images, puis les regroupe en une planche JPEG ; BAYE n'analyse ni la vidéo complète ni sa piste audio.
- Quota de conversation : toute planche transmise à `/api/chat` est comptabilisée dans le quota `image`, car le serveur reçoit une image et ne peut pas vérifier l'origine vidéo du fichier. Le champ de type média du navigateur n'est jamais utilisé pour accorder un quota plus élevé ou différent.
- Le quota `video` reste réservé aux demandes de génération vidéo réelles via `/api/media/generate`, dont le type détermine le moteur demandé côté serveur.
- Aucun fournisseur de secours n'est configuré. En cas de refus, quota atteint ou indisponibilité, la demande échoue sans bascule payante.

## Conditions avant activation

1. **Plan Cloudflare** : vérifier dans le tableau de bord que le compte reste sur Workers Free. Workers AI inclut actuellement 10 000 Neurons gratuits par jour. Si un compte Workers Paid dépasse cette allocation, les requêtes supplémentaires sont facturées. BAYE ne doit pas être basculé sur Workers Paid.
2. **Licence Meta** : lire la Meta Llama 3.2 Community License et l'Acceptable Use Policy. L'opérateur doit prendre lui-même la décision de les accepter.
3. **Accord initial Cloudflare** : la documentation Cloudflare exige un premier appel au modèle avec `{"prompt":"agree"}` afin d'enregistrer l'acceptation. Cet appel n'est pas exécuté automatiquement par BAYE. Ne le lancer qu'après lecture et acceptation explicite des conditions. Utiliser le compte Cloudflare concerné et garder le jeton hors du terminal partagé, du dépôt et des conversations.
4. **Test de disponibilité** : faire ensuite un vrai test contrôlé avec une image non sensible, vérifier la réponse et contrôler les Neurons consommés dans le tableau de bord.
5. **Activation** : seulement après les vérifications précédentes, l'opérateur peut définir les drapeaux d'activation. Le test réel reste obligatoire ; les variables seules ne certifient pas le fonctionnement.

## Variables attendues côté backend Render

Les secrets déjà existants restent exclusivement côté serveur :

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

Les trois confirmations d'activation ne doivent être définies qu'après validation humaine :

- `AI_VISION_ENABLED=true`
- `AI_VISION_META_LICENSE_ACCEPTED=true`
- `AI_VISION_FREE_TIER_CONFIRMED=true`

Optionnel : `AI_VISION_MODEL` peut être omis ; s'il est présent, sa valeur doit être exactement `@cf/meta/llama-3.2-11b-vision-instruct`. Le moteur refuse un autre modèle, notamment `openai/gpt-oss-20b`.

## Erreurs Cloudflare prises en compte

- `3036` : allocation gratuite quotidienne épuisée ; BAYE refuse toute bascule payante.
- `3040` : capacité temporairement indisponible ; ce n'est pas une preuve que le quota gratuit est épuisé.
- `5016` : accord de licence Meta manquant.
- `5035` : modèle nécessitant un plan Workers Paid ; BAYE refuse le changement de plan.

Les erreurs publiques ne reproduisent ni les jetons, ni les identifiants, ni les messages techniques bruts du fournisseur.

## Limites fonctionnelles connues

- Formats images autorisés : JPEG, PNG et WebP.
- Limite applicative : cinq images ou images extraites de vidéo au maximum par message. Au-delà d'un visuel, le navigateur les regroupe localement en une planche JPEG numérotée, plafonnée à 1,2 Mo ; un seul appel Cloudflare est effectué.
- Une analyse de vidéo par échantillonnage consomme le quota `image` de la conversation ; aucune compréhension de la piste audio ni analyse vidéo intégrale n'est revendiquée.
- Aucun statut « opérationnel » ne doit être annoncé avant une vraie analyse d'image réussie.

## Sources officielles

- Modèle et paramètres d'entrée : https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/
- Tutoriel et accord initial Meta : https://developers.cloudflare.com/workers-ai/guides/tutorials/llama-vision-tutorial/
- Prix et allocation : https://developers.cloudflare.com/workers-ai/platform/pricing/
- Codes d'erreur : https://developers.cloudflare.com/workers-ai/platform/errors/
- Politique d'utilisation Meta : https://dev.meta.ai/llama/llama3_2/use-policy
- Licence Meta : https://github.com/meta-llama/llama-models/blob/main/models/llama3_2/LICENSE
