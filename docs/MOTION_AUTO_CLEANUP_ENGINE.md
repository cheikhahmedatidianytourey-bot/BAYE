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


## Prototype local de détection de zones fixes (étape expérimentale)

Le module `src/motion-overlay-candidate-detector.js` ajoute une heuristique locale sans dépendance ni appel réseau. Il compare la variation de luminance de chaque pixel sur 4 à 24 images RGBA réduites (maximum 640 × 360) à celle de son voisinage en mouvement. Les régions fixes et nettement moins variables sont proposées comme `overlay_candidate`.

**Ce résultat n'est ni une reconnaissance sémantique ni une preuve qu'il s'agit d'un filigrane.** Un panneau, un logo appartenant à la scène ou un objet réel fixe peut être signalé. Le score retourné est un indice heuristique, pas une probabilité calibrée. Chaque candidat porte `requiresUserReview: true`. Le suivi/suppression existant refuse volontairement cette catégorie tant qu'elle n'est pas validée par une étape utilisateur explicite.

Le détecteur refuse les scènes sans mouvement suffisant, les images incohérentes et les échantillons hors limites. Les tests utilisent uniquement des images synthétiques : ils vérifient un motif fixe sur fond changeant, un décor immobile, un texte intermittent, les entrées mal formées et le blocage des candidats non confirmés.

### Limites qui restent ouvertes

- Le détecteur n'est pas encore relié à l'interface Motion ni à l'extraction des images vidéo.
- L'intake actuel de `src/chat-media.js` ne prépare que quatre images très espacées ; cela ne suffit pas pour certifier la détection de filigranes mobiles, animés ou brefs.
- Une zone semi-transparente, de faible contraste ou qui change de position peut être manquée.
- Les objets réels fixes peuvent être confondus avec des superpositions ; aucune suppression automatique ne doit partir de cette heuristique seule.
- Aucun inpainting, suivi dense par image, modification de pixels, préservation audio ou export vidéo n'est fourni par ce prototype.


## Interface de prévisualisation locale

Le composant `src/components/MotionOverlayReviewTool.jsx` relie maintenant le détecteur expérimental à l'espace Motion. Il lit la vidéo localement, échantillonne 12 images réparties sur la durée, réduit chaque image à 640 × 360 au maximum, puis affiche les zones candidates sur l'aperçu. Limites UI actuelles : 20 Mo et 90 secondes, comme garde-fous d'entrée.

L'interface ne téléverse pas la vidéo, ne propose pas de bouton de suppression et n'exporte aucun fichier. Elle est une interface d'analyse/prévisualisation, pas la fonction finale demandée. Les candidats restent des heuristiques à vérifier manuellement. L'export, le suivi dense, l'inpainting et les essais Android/Samsung restent bloqués jusqu'à leur implémentation et validation.


## Précontrôle des conteneurs et lecture des métadonnées

- `src/motion-media-format.js` compare la signature binaire du fichier à sa famille de conteneur. L'extension n'est jamais considérée comme une preuve. MKV et WebM partagent EBML : la signature seule ne permet pas de les distinguer sans examiner les éléments internes.
- `src/motion-media-probe.js` lance `ffprobe` localement avec `spawn` sans shell, sur un chemin absolu, avec délai maximal, taille d'entrée et taille de sortie plafonnés. Il relève les pistes vidéo/audio, codecs, dimensions, durée et cadence déclarée.
- Le précontrôle de conteneur et la lecture de métadonnées sont deux étapes distinctes. La réussite de `ffprobe` ne prouve pas que toutes les images peuvent être décodées, que l'audio est synchronisé, ni qu'un nettoyage est possible.
- Les tests du probe utilisent une réponse ffprobe simulée : ils vérifient le contrat, les limites et les erreurs, pas la présence de ffprobe ni la compatibilité réelle des codecs sur Render.
- Le GIF animé est explicitement dirigé vers un pipeline séparé ; aucun traitement GIF n'est revendiqué.

**Statut :** reconnaissance de signatures implémentée ; adaptateur de métadonnées ffprobe implémenté ; décodage complet, prise en charge réelle des codecs sur l'hébergement, reconstruction et export restent non vérifiés / non implémentés.


## Vérification du décodage intégral

- `src/motion-media-decode.js` ajoute une passe FFmpeg locale qui décode la première piste vidéo et les pistes audio, avec `-xerror`, sans shell et sans produire de fichier de sortie.
- Le processus est borné par une taille maximale d'entrée, un délai maximal et une taille maximale de journal. Toute erreur ou limite dépassée bloque la validation.
- Le test automatisé utilise un processus simulé : il vérifie les arguments, les erreurs et les garde-fous. Il ne remplace pas un essai sur de vrais fichiers avec une installation FFmpeg réelle.
- Le résultat `full_decode_succeeded` indique uniquement que cette passe de décodage a terminé avec succès. Il ne prouve ni la synchronisation audiovisuelle perceptuelle, ni la qualité visuelle, ni la détection ou la suppression des filigranes.
- L'adaptateur ne choisit pas encore les pistes vidéo alternatives, les sous-titres, les flux de données ou les codecs HDR spécifiques. Ces cas nécessitent des tests dédiés avant d'élargir la promesse de compatibilité.

**Statut :** contrat de décodage intégral implémenté et tests simulés ajoutés ; exécution réelle sur les vidéos de référence et sur les environnements d'hébergement non vérifiée.

## Orchestration locale du précontrôle média

- `src/motion-media-orchestrator.js` enchaîne dans l'ordre : ouverture contrôlée du fichier local et lecture de sa signature, reconnaissance du conteneur, lecture des métadonnées par FFprobe, puis passe de décodage FFmpeg.
- La signature est lue depuis le fichier local sans charger toute la vidéo en mémoire. La taille du fichier est vérifiée avant les outils externes ; les appels FFprobe/FFmpeg restent sans shell et conservent leurs propres délais et plafonds.
- Si la signature est inconnue, si FFprobe échoue ou si FFmpeg échoue, le parcours s'arrête à l'étape concernée. Le rapport retourne `preflight_blocked` et ne prétend pas que le média est prêt.
- Si plusieurs pistes vidéo sont déclarées, seule la première étant actuellement décodée, le résultat est `partial_validation` et le nombre de pistes non vérifiées est indiqué.
- L'absence de piste audio est distinguée d'une piste audio effectivement passée dans la commande de décodage.
- Le résultat `media_preflight_succeeded` signifie uniquement que le conteneur a été reconnu, que les métadonnées ont été lues et que la portée de décodage actuellement prise en charge a réussi. Il ne prouve ni synchronisation audiovisuelle perceptuelle, ni qualité visuelle, ni détection, reconstruction ou suppression de filigrane.
- Aucun média n'est modifié, aucun fichier de sortie n'est créé et `cleanupReady` reste toujours `false`.

Les tests de l'orchestrateur utilisent des fichiers et processus simulés. Ils valident l'ordre des étapes, les arrêts en cas d'échec, les pistes alternatives et les limites ; ils ne constituent pas encore un essai FFmpeg/FFprobe réel sur les vidéos de référence.


## Corpus synthétique BAYE — première brique de données contrôlées

Le script `scripts/motion-synthetic-dataset.js` génère localement des paires SVG image/masque et des métadonnées, sans téléchargement, modèle tiers, dépendance ajoutée ni appel réseau. Les motifs sont géométriques et générés par BAYE ; les exemples négatifs ont un masque entièrement noir. Les échantillons sont répartis de façon déterministe en entraînement, validation et test, avec une graine reproductible.

Commande depuis la racine du dépôt :

```bash
npm run motion:dataset -- ./artifacts/motion-synthetic-v1 100
```

Le manifeste indique le nombre d'échantillons, les répartitions et les limites. Les SVG peuvent être rasterisés par un futur pipeline d'entraînement contrôlé. Les données sont synthétiques et ne contiennent ni vidéos réelles ni ressources externes.

**Portée exacte :** cette brique crée des données et des masques de vérité terrain pour la géométrie qu'elle génère. Elle n'entraîne aucun réseau, ne fournit aucun détecteur sémantique, ne mesure aucune précision sur le monde réel et n'autorise aucune suppression automatique. Un modèle devra être entraîné séparément, évalué sur un jeu de test distinct et confronté à des médias autorisés variés avant de pouvoir satisfaire le contrat de rôle BAYE MOTION.


## Corpus synthétique temporel BAYE — séquences vidéo contrôlées

Le script `scripts/motion-synthetic-sequences.js` génère des séquences SVG image/masque pour tester les comportements temporels avant tout entraînement ou intégration. Il couvre cinq motifs contrôlés : superposition fixe, superposition mobile, superposition intermittente, séquence négative sans superposition et changement de scène. Les métadonnées indiquent la présence et la position du motif par image.

La séparation entraînement/validation/test est faite **au niveau de la séquence entière** : aucune image d'une même séquence ne traverse plusieurs partitions. Cela évite une fuite triviale entre images voisines d'une même séquence.

Commande :

```bash
npm run motion:sequences -- ./artifacts/motion-sequences-v1 25 8
```

Les paramètres sont le dossier de sortie, le nombre de séquences et le nombre d'images par séquence (4 à 48). Le manifeste indique le total d'images, les partitions et les types de séquences.

**Limites :** ces séquences restent des SVG synthétiques, pas des vidéos réelles ni un corpus représentatif. Elles testent la cohérence des masques et des trajectoires générées, mais ne prouvent ni la capacité d'un détecteur, ni sa précision, ni la qualité de reconstruction. Aucun réseau n'est entraîné et aucune suppression automatique n'est autorisée par cette étape.


### Rasterisation locale PNG

Le générateur de séquences produit désormais, pour chaque image SVG, une paire PNG RGBA 320×180 : `frame-NNN.image.png` et `frame-NNN.mask.png`. L'encodage PNG utilise uniquement les modules intégrés à Node.js ; aucune dépendance ni ressource réseau n'est ajoutée. Les SVG restent conservés comme sources inspectables. Les masques PNG sont opaques, noirs hors de la zone synthétique et blancs dans la région géométrique annotée.

Cette rasterisation est déterministe et adaptée à la préparation de petits jeux de données expérimentaux. Elle n'est pas un rasteriseur SVG généraliste et ne prétend pas reproduire un rendu navigateur. La génération actuelle utilise des formes géométriques contrôlées. Les données PNG ne prouvent toujours aucune performance sur des vidéos réelles et ne constituent pas un modèle entraîné.
