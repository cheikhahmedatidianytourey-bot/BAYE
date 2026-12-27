# BAYE Motion — moteur automatique de nettoyage vidéo

## État vérifié de cette branche

Cette étape ajoute uniquement une brique de suivi temporel des candidats fournis par un détecteur externe ou local.

- `src/motion-auto-cleanup-core.js` valide les détections, associe des boîtes entre les images échantillonnées et interrompt le suivi aux changements de scène.
- Seules les catégories explicites `watermark`, `logo` et `watermark_text` sont éligibles. Les catégories génériques `subtitle`, `caption` et `scene_text` sont exclues.
- Une détection isolée ou de confiance insuffisante ne produit aucune zone candidate.
- Les zones ne sont jamais extrapolées à travers une image où aucun élément n'a été détecté.
- `buildWatermarkMaskPlan` produit seulement des coordonnées candidates ; il n'altère aucune image ni vidéo.

**Cette étape ne contient pas encore de détecteur, de moteur d'inpainting, de suivi dense image par image ni d'export vidéo. Elle ne rend donc pas encore BAYE Motion utilisable pour une suppression automatique de filigrane.**

## Limites des briques existantes

L'intake vidéo de `src/chat-media.js` extrait actuellement quatre images échantillonnées, entre 8 % et 92 % de la durée, et la capacité Vision existante envoie une image ou une planche d'images à Cloudflare Workers AI. Elle est désactivée par défaut, dépend de l'acceptation explicite des conditions, d'un compte/jeton et du quota gratuit. Elle renvoie du texte d'analyse ; elle ne fournit pas encore de boîtes de détection validées ni de pixels reconstruits.

Le traitement de `src/watermark-removal.js` dans les PR précédentes reconstruit des zones fixes sélectionnées manuellement par interpolation. Ce mécanisme ne doit pas être présenté comme un détecteur ou un inpainting temporel.

## Étapes indispensables avant une fonction opérationnelle

1. **Détecteur** : intégrer un modèle de détection/OCR utilisable sans dépense automatique, avec provenance et limites explicites. Il devra distinguer filigranes et logos des sous-titres, panneaux, textes de scène et éléments à conserver. Si aucun moteur compatible n'est disponible, refuser le traitement automatique plutôt que deviner.
2. **Analyse temporelle** : analyser suffisamment d'images et les changements de scène ; la sélection actuelle de quatre images ne suffit pas à garantir qu'un filigrane animé ou bref sera trouvé.
3. **Suivi et masques** : convertir les détections structurées en masques par image, tester les mouvements, apparitions, disparitions et changements de plan.
4. **Reconstruction** : intégrer un véritable moteur d'inpainting vidéo cohérent dans le temps. Un simple flou, rectangle ou interpolation rectangulaire ne satisfait pas le besoin.
5. **Export** : préserver les images non modifiées autant que possible ainsi que la piste audio, sa synchronisation, la durée, la cadence, la résolution et les métadonnées pertinentes. Vérifier le fichier final avant de déclarer la réussite.
6. **Preuves** : comparer les vidéos originales et rendues sur des clips autorisés, avec mesures de qualité dans et hors des zones corrigées, contrôles de faux positifs, tests de non-régression et essais Android/Samsung.

## Règle de sortie

Le fichier exporté est uniquement le flux vidéo corrigé : aucun logo BAYE, texte explicatif, bordure, rectangle, flou de masquage ou rapport ne doit être incrusté. L'interface peut afficher les contrôles et les erreurs hors du fichier.

Ne jamais promettre une récupération parfaite des pixels occultés : sans copie originale de ces pixels, le moteur ne peut produire qu'une reconstruction estimée. Le statut doit rester bloqué tant que la détection, la reconstruction et la vérification de sortie ne sont pas démontrées.

## Sécurité et coût

- Aucun changement sur `main`, aucune fusion et aucun déploiement Render dans cette étape.
- Ne pas activer la Vision Cloudflare ni accepter de licence au nom de l'utilisateur.
- Aucun fournisseur payant, plan payant, nouvel abonnement ou dépense sans autorisation préalable.
- Le traitement ne doit être proposé que pour les médias que l'utilisateur possède ou est autorisé à modifier.
