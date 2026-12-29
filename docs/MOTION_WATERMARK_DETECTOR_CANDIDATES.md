# BAYE MOTION — nouveaux candidats de détection de filigranes

Date d'évaluation : 2026-12-29  
Périmètre : examen documentaire des fiches modèles publiques. Aucun poids téléchargé, aucune dépendance installée, aucune inférence exécutée et aucune vidéo envoyée.

## Résultat

Deux candidats ONNX spécialisés dans la détection de filigranes ont été identifiés :

- `ayan4m1/Watermark-Detection-YOLO11-ONNX`
- `ayan4m1/Watermark-Detection-YOLO26-ONNX`

Les deux fiches indiquent une licence **AGPL-3.0**, une tâche de détection d'objets, une intégration proposée via Transformers.js et le dataset `bastienp/visible-watermark-pita`. Les cartes de modèle décrivent un détecteur entraîné pour repérer des filigranes et produire des boîtes candidates.

## Décision d'intégration

**Non intégrés.** La licence AGPL-3.0 est incompatible avec une intégration propriétaire/commerciale de BAYE sans analyse juridique et décision de licence explicite. La licence du modèle de base, du dataset, des poids exportés et de toutes les dépendances doit aussi être vérifiée séparément ; le seul badge de la fiche modèle ne suffit pas à établir la chaîne complète des droits.

Les fiches indiquent une compatibilité WebGPU, mais ne prouvent pas les performances sur le téléphone Samsung cible, ni un fonctionnement CPU/WASM acceptable, ni la précision sur des vidéos réelles variées. Le seuil d'exemple de 0,5 ne répond pas au seuil de sécurité BAYE de 0,98 et ne constitue pas une mesure de précision indépendante.

## Limites fonctionnelles

Même si un détecteur renvoie des boîtes, cela ne prouve pas qu'il distingue toujours un filigrane d'un logo légitime, d'un texte incrusté utile ou d'un élément de décor. Il faudrait mesurer faux positifs et faux négatifs sur un corpus autorisé, multi-scènes et représentatif, avec séparation stricte entre données d'entraînement et d'évaluation.

Le détecteur ne fournit pas à lui seul :
- le suivi temporel fiable image par image ;
- la segmentation précise des pixels à reconstruire ;
- la reconstruction temporelle ;
- la conservation audio et la synchronisation ;
- l'encodage et l'export d'une nouvelle copie ;
- la validation visuelle indépendante de la sortie.

## Sources examinées

- YOLO11 ONNX model card : https://huggingface.co/ayan4m1/Watermark-Detection-YOLO11-ONNX
- YOLO26 ONNX model card : https://huggingface.co/ayan4m1/Watermark-Detection-YOLO26-ONNX
- Dataset référencé : https://huggingface.co/datasets/bastienp/visible-watermark-pita

## État BAYE

Ces modèles sont des pistes documentées, pas des moteurs intégrés ou validés. Aucun appel fournisseur ni coût n'a été engagé. Le verrou de nettoyage demeure fermé tant qu'un détecteur juridiquement exploitable, techniquement validé et mesuré sur des vidéos réelles n'est pas disponible.
