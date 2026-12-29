# BAYE MOTION — présélection des détecteurs visibles
Date : 29 décembre 2026
Branche cible : feat/motion-auto-watermark-cleanup-2026-12-27
Périmètre : recherche documentaire uniquement. Aucun poids téléchargé, aucune dépendance installée, aucune inférence exécutée, aucune vidéo traitée et aucune dépense engagée.

## Décision
Aucun détecteur n'est approuvé pour l'intégration. Les candidats ci-dessous sont classés selon leur adéquation fonctionnelle et les droits documentés, sans confondre licence déclarée et validation complète de la chaîne de provenance.

## Candidats examinés

### 1. christophernavas/watermark-remover — candidat de segmentation à examiner
- Fiche : https://huggingface.co/christophernavas/watermark-remover
- La fiche annonce six modèles UNet++ spécialisés (texte centré, motifs de ligne, logos, texte superposé, texte répété, petits filigranes de coin), sous Apache-2.0.
- Chaque poids annoncé fait environ 84 Mo ; six poids représentent environ 504 Mo.
- La fiche indique explicitement « Best Val IoU: N/A » pour les six modèles. Elle décrit un entraînement sur des filigranes synthétiques, mais ne fournit pas de métrique indépendante permettant de mesurer la précision de segmentation.
- Le code d'utilisation documenté repose sur PyTorch et segmentation_models_pytorch. L'export ONNX, l'exécution WASM/Android, la latence et la mémoire n'ont pas été démontrés.
- La fiche de modèle ne documente pas suffisamment le générateur de données, les licences des ressources d'entraînement ni la représentativité des données.
- Conclusion : **candidat de laboratoire seulement**. Apache-2.0 est un signal favorable pour le dépôt et les poids tels que déclarés, mais ne suffit pas à établir toute la provenance juridique ni la qualité du modèle. Ne pas intégrer avant audit de provenance, inspection de sécurité des poids, reproduction de l'inférence et évaluation indépendante sur des vidéos autorisées.

### 2. prithivMLmods/Watermark-Detection-SigLIP2 — rejeté pour la localisation
- Fiche : https://huggingface.co/prithivMLmods/Watermark-Detection-SigLIP2
- La fiche annonce Apache-2.0 pour le modèle et une classification binaire image entière (watermark / no watermark), sans masque ni boîte de localisation.
- La fiche annonce precision 0,9622 et recall 0,9048 pour la classe watermark, mais ce sont des résultats rapportés par l'auteur, pas une validation indépendante BAYE.
- Le jeu de données référencé qwertyforce/scenery_watermarks est sous CC-BY-NC-4.0. Cette restriction non commerciale empêche de retenir ce modèle pour la trajectoire commerciale de BAYE sans clarification/licence distincte.
- Conclusion : **non retenu**. Une classification image entière ne peut pas fournir directement le masque de pixels nécessaire au nettoyage.

### 3. neptun-org/wam-onnx — rejeté pour le cas d'usage visible
- Fiche : https://huggingface.co/neptun-org/wam-onnx
- La fiche annonce MIT et un détecteur ONNX de filigranes invisibles dérivé du checkpoint MIT de Watermark Anything.
- Le détecteur est destiné à détecter les filigranes encodés par cette famille de méthodes ; ce n'est pas un détecteur général de textes/logos visibles incrustés dans une vidéo.
- Le poids du détecteur annoncé est d'environ 374 Mo.
- Conclusion : **non retenu pour le nettoyage de filigranes visibles**. Licence favorable, mais tâche fonctionnelle différente.

### 4. corzent/yolo11x_watermark_detection — rejeté
- Fiche : https://huggingface.co/corzent/yolo11x_watermark_detection
- Le dépôt affiche MIT et rapporte des métriques de détection, mais sa propre fiche précise : « research and educational purposes only » et interdit l'usage pour retirer des filigranes de contenus protégés par droit d'auteur.
- Le checkpoint de base indiqué est fancyfeast/joycaption-watermark-detection ; la licence et la provenance complète de ce checkpoint et des données d'entraînement ne sont pas établies ici.
- Conclusion : **non retenu** pour BAYE.

## Règles de sélection
Un candidat futur devra satisfaire simultanément :
1. Licence vérifiée du code, des poids, du checkpoint de base, des dépendances et des données d'entraînement, compatible avec les usages BAYE envisagés.
2. Sortie de segmentation/localisation exploitable, et non une simple classification image entière.
3. Rapport de validation reproductible avec précision, rappel, IoU/Dice et taux de faux positifs, sur des scènes variées et des éléments légitimes à préserver.
4. Exécution locale gratuite démontrée sur le matériel cible, avec mémoire, stockage et temps mesurés.
5. Tests vidéo temporels et validation indépendante avant d'autoriser la reconstruction/export.
6. Échec fermé : aucune suppression automatique si la confiance ou la provenance ne satisfont pas les seuils BAYE.

## Statut
**Détecteur sémantique : non sélectionné, non intégré, non testé.**
Cette note ne modifie pas le code d'exécution et ne rend pas le moteur opérationnel. Aucun changement n'est apporté à main, aucune fusion ni aucun déploiement Render.
