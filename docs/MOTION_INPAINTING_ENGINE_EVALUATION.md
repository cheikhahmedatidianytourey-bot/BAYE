# BAYE Motion — évaluation des moteurs d'inpainting vidéo

Date de vérification : 2026-12-29  
Périmètre : recherche documentaire uniquement. Aucun modèle téléchargé, aucune dépendance installée, aucune vidéo traitée, aucune dépense engagée.

## Décision

**Aucun moteur candidat n'est actuellement validé pour intégration dans BAYE MOTION.** Le besoin est un inpainting vidéo temporel local, sans fournisseur payant, avec une licence compatible avec l'évolution commerciale de BAYE et des ressources réellement disponibles.

## Candidats examinés

### ProPainter — rejeté comme dépendance directe

- Projet : https://github.com/sczhou/ProPainter
- Inpainting vidéo temporel et propagation de contenu.
- Le dépôt et les poids sont déclarés sous licence NTU S-Lab 1.0, réservée à l'usage non commercial ; une autorisation distincte est nécessaire pour l'usage commercial.
- L'installation documentée requiert PyTorch et CUDA.
- Conclusion : ne pas intégrer ni redistribuer comme moteur BAYE sans clarification/licence commerciale écrite. Ce n'est pas compatible avec la trajectoire commerciale visée.

### DiffuEraser — candidat de recherche, pas candidat déployable actuellement

- Projet : https://github.com/lixiaowen-xw/DiffuEraser
- Le dépôt annonce une licence Apache-2.0 pour son code, mais précise qu'il utilise ProPainter comme modèle prior et que la licence ProPainter doit également être respectée. Le dépôt indique qu'un autre prior pourrait être substitué ; cette substitution n'est pas fournie ni validée ici.
- Le README annonce environ 12 Go de VRAM pour 640×360, 20 Go pour 960×540 et 33 Go pour 1280×720, pour une séquence de référence de 250 images. Il nécessite aussi plusieurs poids pré-entraînés ; le dossier Stable Diffusion complet dépasse 30 Go, avec un sous-ensemble minimal annoncé autour de 4 Go.
- Conclusion : intéressant techniquement, mais non compatible avec l'environnement CPU-only déjà observé pour l'essai BAYE MOTION et non intégrable en l'état sans traiter la dépendance ProPainter, vérifier toutes les licences des poids et disposer d'un GPU suffisant. Aucun téléchargement ni lancement n'a été effectué.


### VOID (Netflix) — rejeté pour BAYE en l'état

- Projet : https://github.com/netflix/void-model
- Le dépôt propose un inpainting vidéo temporel en deux passes, avec un modèle CogVideoX-Fun-V1.5-5b-InP et deux checkpoints VOID. La documentation indique un besoin d'au moins 40 Go de VRAM pour le notebook de démarrage.
- La chaîne de génération des masques mentionne un appel à l'API Gemini et demande une clé API ; son étape initiale de sélection de points est manuelle. Cela ne satisfait ni le fonctionnement sans fournisseur externe ni le parcours automatique demandé.
- Le modèle de base CogVideoX-Fun-V1.5-5b-InP fait environ 21,1 Go et sa licence CogVideoX indique que l'usage commercial nécessite une inscription et une licence commerciale de base. Le badge Apache-2.0 affiché pour le dépôt VOID ne remplace donc pas la vérification de la licence du modèle de base et des autres composants.
- SAM2 est annoncé sous Apache-2.0 ; SAM3 possède une licence distincte qui doit être examinée séparément avant toute intégration.
- Conclusion : candidat de recherche intéressant, mais rejeté pour l'intégration immédiate dans BAYE : matériel inaccessible/ non prouvé gratuitement, dépendance API Gemini dans le pipeline de masque, intervention manuelle initiale et contrainte de licence du modèle de base. Aucun téléchargement, appel Gemini, installation ou test d'inférence n'a été effectué.

## Contraintes d'environnement BAYE

- Le test d'environnement antérieur a signalé PyTorch CPU et CUDA indisponible.
- Le dépôt BAYE actuel est une application Node/React ; son `package.json` ne contient pas de moteur Python/PyTorch/OpenCV de vidéo-inpainting.
- Les modules FFmpeg de la PR #314 vérifient et décodent les médias ; ils ne reconstruisent pas les pixels et ne produisent pas de fichier corrigé.
- La disponibilité de GPU, de FFmpeg/FFprobe et de stockage durable sur le service Render n'est pas démontrée par les tests simulés actuels.

## Conditions minimales avant sélection

1. Licence du code, des poids et de chaque dépendance vérifiée pour l'usage prévu de BAYE, y compris commercial ; aucun composant non commercial non autorisé.
2. Exécution locale ou infrastructure gratuite réellement disponible, avec capacité GPU/RAM/stockage mesurée. Aucun GPU payant, API ou abonnement implicite.
3. Modèle testé sur une vidéo autorisée avec masque image par image, sans dégrader les logos/objets de scène à conserver.
4. Export MP4 vérifié : durée, résolution, cadence, audio et synchronisation.
5. Mesures visuelles avant/après, inspection des artefacts et tests de non-régression.
6. Échec fermé : si le moteur ou la qualité ne sont pas suffisants, aucun faux statut « corrigé » et aucun fichier présenté comme réussi.

## Suite technique

Ne pas installer ProPainter ou DiffuEraser dans BAYE à ce stade. Chercher d'abord un modèle et des poids dont les licences sont compatibles, puis établir un environnement d'essai gratuit disposant réellement des ressources nécessaires. Si aucun environnement adapté n'est disponible, documenter le blocage plutôt que simuler une capacité.

## Sources consultées

- ProPainter README et licence : https://github.com/sczhou/ProPainter
- DiffuEraser README, ressources GPU et dépendances de licence : https://github.com/lixiaowen-xw/DiffuEraser
- Modèle DiffuEraser : https://huggingface.co/lixiaowen/diffuEraser

Aucun fournisseur externe n'a été appelé pour traiter des médias. Aucune vidéo utilisateur n'a été envoyée.


## Sources supplémentaires — VOID et composants

- VOID (dépôt officiel, pipeline, GPU, sélection de points et clé Gemini) : https://github.com/netflix/void-model
- VOID model card : https://huggingface.co/netflix/void-model
- Licence du modèle CogVideoX-Fun-V1.5-5b-InP : https://huggingface.co/alibaba-pai/CogVideoX-Fun-V1.5-5b-InP/blob/main/LICENSE
- Dépôt SAM2 et licence : https://github.com/facebookresearch/sam2
- Licence SAM3 : https://github.com/facebookresearch/sam3/blob/main/LICENSE


### LaMa ONNX — brique image candidate, pas moteur vidéo

- Référence du modèle : https://huggingface.co/Carve/LaMa-ONNX
- Le modèle ONNX publié est sous Apache-2.0 selon sa fiche et pèse environ 208 Mo ; son entrée est de taille fixe 512×512. OpenCV Zoo publie également une variante LaMa sous Apache-2.0.
- LaMa réalise de l'inpainting d'image. Il ne fournit pas, à lui seul, le suivi d'un filigrane entre les images, la cohérence temporelle, la segmentation automatique ni l'export vidéo.
- Une architecture hybride pourrait être étudiée : suivi/flux optique et mémoire de fond entre les images, puis LaMa seulement pour les pixels jamais observés auparavant, avec composition des zones modifiées et conservation des pixels hors masque. Cette architecture est une hypothèse de conception, pas une capacité actuellement codée ou testée dans BAYE.
- Risques à mesurer avant intégration : scintillement entre images, dérive du flux optique, bords visibles, mémoire sur les longues vidéos, performances CPU et qualité sur filigranes mobiles/transparents.
- Conclusion : **meilleure piste de prototypage à faible coût matériel**, car un modèle ONNX d'image est bien plus léger que les candidats vidéo diffusion ; mais ce n'est pas encore une solution automatique complète. Il faut aussi vérifier les licences des outils de segmentation/suivi choisis et tester l'inférence sur le matériel réellement disponible. Aucun poids téléchargé, aucune dépendance installée et aucun test d'inférence effectué.


## Sources supplémentaires — LaMa

- Fiche modèle LaMa ONNX et licence Apache-2.0 : https://huggingface.co/Carve/LaMa-ONNX
- Poids ONNX (208 Mo, SHA-256 publié) : https://huggingface.co/Carve/LaMa-ONNX/blob/main/lama_fp32.onnx
- OpenCV Zoo LaMa et licence Apache : https://github.com/opencv/opencv_zoo/blob/main/models/inpainting_lama/README.md



### Piste CPU navigateur — OpenCV.js + ONNX Runtime Web + LaMa

Évaluation documentaire du 29 décembre 2026 ; aucune dépendance ajoutée et aucun prototype exécuté.

- **Suivi classique : OpenCV.js / Farneback.** La documentation officielle OpenCV.js expose `calcOpticalFlowFarneback` pour calculer un champ de mouvement dense entre deux images. Les versions OpenCV 4.5.0 et ultérieures sont sous Apache-2.0. Cette brique n'a pas besoin d'un modèle neuronal ni de poids séparés pour le flux optique.
- **Inférence image : ONNX Runtime Web.** La documentation officielle indique que le backend WebAssembly (CPU) fonctionne dans Chrome Android et les navigateurs modernes, et que l'inférence peut rester dans le navigateur, hors ligne après chargement des ressources, sans envoyer la vidéo au serveur. Le dépôt ONNX Runtime indique une licence MIT. La fiche et les dépendances du modèle LaMa doivent toutefois être vérifiées séparément.
- **Architecture à prototyper, sans la considérer comme validée :** décoder localement les images ; détecter/valider une zone candidate ; calculer le flux optique entre images successives ; transporter le masque et les observations de fond ; reconstruire en priorité avec les pixels du fond observés dans d'autres images ; appeler LaMa uniquement pour les parties qui restent inconnues ; recomposer en conservant strictement les pixels hors masque ; réencoder vidéo et audio en contrôlant les métadonnées.
- **Limite fondamentale :** Farneback estime le déplacement apparent des pixels, pas leur signification. Il ne sait pas reconnaître à lui seul un filigrane plutôt qu'une enseigne, un logo de vêtement ou un objet fixe. Ses hypothèses de constance d'intensité et de voisinage de mouvement peuvent échouer avec occultations, changements de scène, reflets, flou, zooms ou mouvements rapides. Le détecteur sémantique/anti-faux-positifs reste donc le verrou principal.
- **Compatibilité matérielle :** le support WASM CPU dans Chrome Android est documenté, mais cela ne prouve ni la vitesse, ni la mémoire, ni la capacité à traiter une vidéo longue sur le Samsung cible. Le modèle LaMa annoncé à environ 208 Mo impose en outre un téléchargement initial important ; le budget RAM/stockage et le temps d'inférence doivent être mesurés sur appareil réel.
- **Décision :** meilleure voie d'essai sans GPU payant à ce stade, parce qu'elle évite un serveur GPU et peut rester locale au navigateur. **Statut : piste théorique, non intégrée, non testée, non opérationnelle.** Ne pas ajouter les dépendances ni télécharger les poids avant un essai contrôlé sur appareil réel et une vérification complète des licences du modèle, des poids et des composants livrés.

#### Sources officielles complémentaires

- OpenCV.js — flux optique dense Farneback : https://github.com/opencv/opencv/blob/5.x/doc/js_tutorials/js_video/js_lucas_kanade/js_lucas_kanade.markdown
- Licence OpenCV 4.5.0+ Apache-2.0 : https://opencv.org/license/
- ONNX Runtime Web — compatibilité WASM CPU, dont Chrome Android : https://onnxruntime.ai/docs/get-started/with-javascript/web.html
- ONNX Runtime Web — inférence locale navigateur et modes CPU/GPU : https://onnxruntime.ai/docs/tutorials/web/
- Licence ONNX Runtime MIT : https://github.com/microsoft/onnxruntime/blob/main/LICENSE


### Prototype CPU isolé — médiane temporelle à caméra fixe

Prototype ajouté le 29 décembre 2026 dans :
- `src/motion-temporal-background-prototype.js`
- `src/motion-temporal-background-prototype.test.js`

Le module reçoit des images RGBA de mêmes dimensions et un masque explicite par image. Pour chaque pixel masqué, il calcule la médiane des observations du même pixel dans les autres images où ce pixel n'est pas masqué. Les pixels hors masque sont copiés sans modification ; les données sources ne sont pas mutées. Si le fond n'est jamais observé à un pixel masqué, le pixel reste inchangé et le résultat est déclaré incomplet.

Bornes du prototype : 2 à 24 images, maximum 640 × 360, maximum 230 400 pixels par image. Aucune dépendance externe, aucun poids de modèle, aucune requête réseau.

**Validation locale ciblée : 5 tests réussis, 0 échec** avec Node.js v22.16.0 sur le module isolé. Les tests couvrent reconstruction depuis une observation propre, préservation hors masque et des entrées, refus lorsque le fond n'est jamais visible, médiane temporelle, dimensions/masques invalides et limite de nombre d'images.

**Limites strictes :** prototype synthétique uniquement ; masque fourni explicitement ; caméra supposée fixe ; pas de flux optique, pas de suivi de mouvement, pas de détection automatique, pas de LaMa, pas d'encodage vidéo, pas de préservation audio. Les cinq tests ne constituent pas une validation vidéo réelle ni une preuve de performance sur Android.

**Statut : prototype CPU isolé intégré à la branche, tests unitaires ciblés réussis ; moteur de nettoyage vidéo toujours non opérationnel.** Ne pas relier ce module à l'interface ou à l'export tant que le suivi de mouvement, la détection fiable et les preuves de qualité vidéo ne sont pas disponibles.


## Mesures du benchmark CPU synthétique — commit 3967cd2

Exécution GitHub Actions du 29 décembre 2026, sur le runner CI, avec les paramètres par défaut : images RGBA synthétiques de 320 × 180 ; 6 images pour le prototype temporel. Les deux prototypes ont terminé avec `complete: true`, 858 pixels masqués reconstruits et 0 pixel non résolu.

| Prototype | Temps mesuré | Entrée / sortie | Variation heap | Variation RSS |
|---|---:|---:|---:|---:|
| Déplacement global | 28,31 ms | 460 800 / 460 800 octets | +317 368 octets | +3 571 712 octets |
| Médiane temporelle, caméra fixe | 11,02 ms | 1 382 400 / 1 382 400 octets | −89 760 octets | +3 670 016 octets |

Ces valeurs sont une mesure ponctuelle propre au runner GitHub et aux données synthétiques. La variation négative du heap reflète la mesure mémoire instantanée et ne signifie pas une économie mémoire garantie. Ces résultats ne démontrent ni la qualité sur une vraie vidéo, ni la vitesse, ni la consommation mémoire sur Android/Samsung. Ils ne valident pas la détection automatique, le flux optique dense, l'inpainting vidéo, l'encodage ou la préservation audio.
