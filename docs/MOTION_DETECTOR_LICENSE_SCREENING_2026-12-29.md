# BAYE MOTION — présélection des détecteurs visibles
Date : 29 décembre 2026
Branche cible : feat/motion-auto-watermark-cleanup-2026-12-27
Périmètre : recherche documentaire uniquement. Aucun poids téléchargé, aucune dépendance installée, aucune inférence exécutée, aucune vidéo traitée et aucune dépense engagée.

## Décision
Aucun détecteur n'est approuvé pour l'intégration. Les candidats ci-dessous sont classés selon leur adéquation fonctionnelle et les droits documentés, sans confondre licence déclarée et validation complète de la chaîne de provenance.

## Candidats examinés

### 1. christophernavas/watermark-remover — candidat de laboratoire, non approuvé
- Fiche : https://huggingface.co/christophernavas/watermark-remover
- La fiche actuelle annonce six modèles UNet++ spécialisés (texte centré, motifs de ligne, logos, texte superposé, texte répété, petits filigranes de coin), sous Apache-2.0.
- Chaque poids annoncé fait environ 84 Mo ; six poids représentent environ 504 Mo.
- La fiche actuelle indique explicitement « Best Val IoU: N/A » pour les six modèles.
- **Correction historique importante :** une ancienne version de la fiche affichait IoU 97,48 % et taux de détection 95 % (20/21 images), sur des filigranes de type « Banana ». Ces chiffres appartiennent à une ancienne version et un petit jeu d'évaluation spécifique ; ils ne valident pas les six modèles actuellement publiés. L'historique montre que les anciens poids et descriptions ont été remplacés.
- Le code d'utilisation documenté repose sur PyTorch et segmentation_models_pytorch. L'export ONNX, l'exécution WASM/Android, la latence et la mémoire n'ont pas été démontrés.
- La fiche de modèle ne documente pas suffisamment le générateur de données, les licences des ressources d'entraînement ni la représentativité des données.
- Conclusion : **candidat de laboratoire seulement**. Apache-2.0 est un signal favorable pour le dépôt et les poids tels que déclarés, mais ne suffit pas à établir toute la provenance juridique ni la qualité du modèle. Ne pas intégrer avant audit de provenance, inspection de sécurité des poids, reproduction de l'inférence et évaluation indépendante sur des vidéos autorisées.

### 2. aqumu/watermark-removal — piste de recherche, bloquée par la licence
- Dépôt : https://github.com/aqumu/watermark-removal
- Le dépôt décrit une segmentation U-Net automatique et un réseau de suppression séparé, entraînés à partir de triplets synthétiques (image propre, image filigranée, masque). Il décrit aussi un pipeline d'inférence image.
- Le dépôt GitHub renvoie `license: null` et aucun fichier LICENSE n'a été trouvé à la racine lors de l'inspection. La présence de code public ne donne pas automatiquement un droit de réutilisation, de modification ou de redistribution.
- Le README décrit un générateur qui télécharge des images depuis une source de données et des scripts d'entraînement ; les droits des images sources et des poids pré-entraînés éventuels doivent aussi être établis.
- Les instructions sont basées sur Python/PyTorch ; aucun export ONNX ni exécution Android/WASM n'est démontré dans les éléments examinés.
- Conclusion : **non intégrable tant qu'une licence explicite et la provenance des données/poids ne sont pas établies**. Ne pas cloner, installer, entraîner ou redistribuer comme composant BAYE à ce stade.

### 3. prithivMLmods/Watermark-Detection-SigLIP2 — rejeté pour la localisation
- Fiche : https://huggingface.co/prithivMLmods/Watermark-Detection-SigLIP2
- La fiche annonce Apache-2.0 pour le modèle et une classification binaire image entière (watermark / no watermark), sans masque ni boîte de localisation.
- La fiche annonce des métriques de classification rapportées par l'auteur, mais ce ne sont pas une validation indépendante BAYE.
- Le jeu de données référencé qwertyforce/scenery_watermarks est identifié comme source d'entraînement ; la compatibilité de licence de toute la chaîne de données et des poids doit être établie avant usage commercial.
- Conclusion : **non retenu pour la localisation**. Une classification image entière ne peut pas fournir directement le masque de pixels nécessaire au nettoyage.

### 4. neptun-org/wam-onnx — rejeté pour le cas d'usage visible
- Fiche : https://huggingface.co/neptun-org/wam-onnx
- La fiche annonce MIT et un détecteur ONNX de filigranes invisibles dérivé du checkpoint MIT de Watermark Anything.
- Le détecteur vise les filigranes encodés par cette famille de méthodes ; ce n'est pas un détecteur général de textes/logos visibles incrustés dans une vidéo.
- Conclusion : **non retenu pour le nettoyage de filigranes visibles**. Licence favorable, mais tâche fonctionnelle différente.

### 5. corzent/yolo11x_watermark_detection — rejeté
- Fiche : https://huggingface.co/corzent/yolo11x_watermark_detection
- Le dépôt affiche MIT et rapporte des métriques de détection, mais sa propre fiche précise « research and educational purposes only » et interdit l'usage pour retirer des filigranes de contenus protégés par droit d'auteur.
- Le checkpoint de base et la provenance complète des données d'entraînement ne sont pas établis ici.
- Conclusion : **non retenu** pour BAYE.

## Règles de sélection
Un candidat futur devra satisfaire simultanément :
1. Licence vérifiée du code, des poids, du checkpoint de base, des dépendances et des données d'entraînement, compatible avec les usages BAYE envisagés.
2. Sortie de segmentation/localisation exploitable, et non une simple classification image entière.
3. Rapport de validation reproductible avec précision, rappel, IoU/Dice et taux de faux positifs, sur des scènes variées et des éléments légitimes à préserver.
4. Exécution locale gratuite démontrée sur le matériel cible, avec mémoire, stockage et temps mesurés.
5. Tests vidéo temporels et validation indépendante avant d'autoriser la reconstruction/export.
6. Échec fermé : aucune suppression automatique si la confiance ou la provenance ne satisfont pas les seuils BAYE.

## Prochaine étape
Ne pas intégrer ni télécharger les modèles listés. Chercher un modèle de segmentation dont les poids, le code, les données d'entraînement et les dépendances ont des droits explicites, ou construire un détecteur BAYE entraîné sur un corpus synthétique créé à partir d'images que BAYE a le droit d'utiliser. Toute génération de données doit utiliser des images sources libres ou autorisées, et des filigranes artificiels contrôlés. La qualité devra être mesurée sur un jeu de test distinct et jamais réutilisé pour l'entraînement.

## Statut
**Détecteur sémantique : non sélectionné, non intégré, non testé.**
Cette note ne modifie pas le code d'exécution et ne rend pas le moteur opérationnel. Aucun changement n'est apporté à main, aucune fusion ni aucun déploiement Render.


### 6. Diffusion-Dynamics/watermark-segmentation — piste de construction contrôlée, non approuvée
- Dépôt : https://github.com/Diffusion-Dynamics/watermark-segmentation
- Le dépôt contient un fichier LICENSE MIT pour le code du dépôt. Cela ne démontre pas que les poids pré-entraînés, les données d'arrière-plan, les logos d'exemple, les poids du backbone ou toutes les dépendances sont couverts par cette même licence.
- Le README décrit un pipeline de segmentation d'images de logos, un générateur synthétique qui superpose des logos avec des variations d'échelle, rotation, opacité, position et mélange, et un entraînement PyTorch/segmentation_models.pytorch.
- Le README propose un checkpoint pré-entraîné hébergé séparément et cite Flickr8k comme corpus d'arrière-plans de l'installation d'origine. La provenance/licence exacte du checkpoint externe, des poids de backbone, des images d'arrière-plan et des logos doit être vérifiée séparément. Aucun de ces fichiers n'a été téléchargé ni exécuté pour cette revue.
- Le fichier requirements.txt épingle une pile Python/PyTorch étendue, y compris un dépôt Git en dépendance ; aucune preuve d'export ONNX, d'exécution Android/WASM, de latence CPU mobile ou de suivi vidéo temporel n'est fournie dans les fichiers examinés.
- Le dépôt se présente comme un exemple minimal de segmentation et non comme un système vidéo prêt pour production. La segmentation image ne prouve ni la reconstruction des pixels ni la cohérence temporelle.
- Conclusion : **piste de recherche pour concevoir un entraînement BAYE contrôlé, pas un modèle approuvé ni intégrable en l'état**. Une voie plus sûre serait de réimplémenter ou d'adapter uniquement après revue de chaque dépendance, de créer les exemples synthétiques à partir d'images sources et de logos explicitement autorisés, d'entraîner sans checkpoint externe tant que sa provenance n'est pas établie, puis de mesurer sur un test réel autorisé et indépendant. Ne pas cloner, installer, télécharger le checkpoint, entraîner ou intégrer à ce stade.

