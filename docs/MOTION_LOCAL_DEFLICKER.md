# BAYE Motion — correction locale du scintillement

## Fonctionnement

Le module `VideoDeflickerTool` traite le fichier vidéo dans le navigateur, sans envoyer le média à une API ni appeler un fournisseur externe. Il mesure une luminance moyenne à basse résolution pour chaque image lue, estime une référence temporelle lente, puis applique un gain de luminosité borné à l'image exportée.

La piste audio est routée par Web Audio vers le flux local enregistré. Aucun son n'est connecté aux haut-parleurs pendant le traitement. L'enregistrement utilise les API Canvas Capture Stream et MediaRecorder.

## Limites de cette première version

- Entrées : MP4, WebM et MOV lorsque le navigateur sait les décoder.
- Taille du fichier source : 20 Mo maximum.
- Durée : 90 secondes maximum.
- Sortie : WebM, jusqu'à 30 images/s, dimension maximale de 1 920 pixels sur le plus grand côté.
- La correction agit sur les variations globales de luminosité. Elle ne corrige pas les bandes de rolling-shutter, le scintillement localisé, la stabilisation, le bruit, le flou ou les problèmes de balance des blancs.
- Le navigateur doit prendre en charge MediaRecorder, Canvas captureStream, CanvasRenderingContext2D.filter et Web Audio. Un test réel sur chaque navigateur/appareil cible reste nécessaire.
- Le traitement se déroule en temps réel environ : garder BAYE ouvert et l'écran actif pendant l'opération.
- L'export WebM ne garantit pas une compatibilité avec tous les lecteurs vidéo externes.

## Garde-fous

- Aucun nouveau fournisseur, secret, plan payant ou appel réseau n'est requis.
- Le fichier est conservé localement dans le navigateur ; seule l'URL d'objet locale est utilisée pour la prévisualisation et le téléchargement.
- Limites de taille, de durée et de sortie appliquées avant et pendant le traitement.
- L'interface n'annonce une correction terminée qu'après la création d'un Blob vidéo non vide.
- L'algorithme limite le gain et réinitialise sa référence lors des changements de scène importants afin de réduire les variations artificielles.

## Validation

Les tests unitaires couvrent la mesure de luminance, les variations de luminosité, le changement de scène, les limites de correction et l'intensité nulle. Ils ne remplacent pas un test vidéo physique sur Samsung/Android avec une vraie vidéo comportant du scintillement et de l'audio.
