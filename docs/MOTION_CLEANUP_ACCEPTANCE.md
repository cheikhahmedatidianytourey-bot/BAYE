# BAYE Motion — contrat d’acceptation du nettoyage

## Objet

Le module `src/motion-cleanup-acceptance.js` est un verrou qualité « fail closed ». Il n'effectue ni détection, ni suppression, ni reconstruction des pixels. Il interdit simplement à l'application de déclarer un nettoyage réussi lorsque les preuves techniques ou visuelles manquent.

## Preuves obligatoires

- Métadonnées source/sortie : durée, résolution, cadence et nombre de pistes audio.
- Conservation de l'audio et preuve de synchronisation lorsque la source contient du son.
- Évaluation visuelle indépendante : taux résiduel de filigrane, préservation du contenu protégé, cohérence temporelle et taux d'artefacts de reconstruction.
- Vérification des éléments de la scène qui doivent rester, par exemple le logo Orange imprimé sur le maillot de l'échantillon 34121.mp4.

Les scores visuels doivent provenir d'un véritable évaluateur. Ils ne peuvent pas être déduits du score heuristique du détecteur, ni inventés par l'interface.

## Seuils initiaux

Les seuils codés sont des critères d'ingénierie initiaux, pas des performances déjà mesurées ni une garantie universelle : dérive de durée maximale 0,15 s, cadence conservée à 0,01 près, similarité du contenu protégé et cohérence temporelle au moins 0,98, taux de filigrane résiduel nul, artefacts de reconstruction au plus 0,02.

Ils devront être calibrés sur des vidéos autorisées et évaluées indépendamment. Une sortie bloquée ne doit jamais être présentée comme « 100 % corrigée ».

## Limite actuelle

Ce contrat ne fournit pas encore le moteur d'inpainting dense, le suivi image par image, ni l'export vidéo final. La fonctionnalité reste expérimentale jusqu'à l'implémentation et la validation de toute la chaîne.
