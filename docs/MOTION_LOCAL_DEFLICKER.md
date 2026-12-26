# BAYE Motion — correction locale du scintillement

## Fonctionnement

Le module `VideoDeflickerTool` traite le fichier vidéo dans le navigateur, sans envoyer le média à une API ni appeler un fournisseur externe. Il mesure une luminance moyenne à basse résolution pour chaque image lue, estime une référence temporelle lente, puis applique un gain de luminosité borné à l'image exportée.

La piste audio est routée par Web Audio vers le flux local enregistré. Aucun son n'est connecté aux haut-parleurs pendant le traitement. L'enregistrement utilise les API Canvas Capture Stream et MediaRecorder.

## Commande de l'utilisateur

- Le choix « Je souhaite réduire le scintillement » est désactivé par défaut pour chaque nouvelle vidéo.
- Tant que l'utilisateur ne l'active pas, aucun traitement n'est lancé et le fichier original n'est pas modifié.
- L'utilisateur règle lui-même l'intensité entre 0 et 100 %.
- À 0 %, le moteur transmet les images sans appliquer de gain de correction.
- Le traitement commence uniquement après l'action explicite « Corriger la vidéo ».
- L'utilisateur peut annuler le traitement en cours.

## Étape actuelle et limites

- Entrées : MP4, WebM et MOV lorsque le navigateur sait les décoder.
- Taille du fichier source : 20 Mo maximum.
- Durée actuelle de cette étape : 2 minutes maximum (progression depuis la limite initiale de 90 secondes).
- Sortie : WebM, jusqu'à 30 images/s, dimension maximale de 1 920 pixels sur le plus grand côté.
- Taille de sortie : 100 Mo maximum.
- La correction agit sur les variations globales de luminosité. Elle ne corrige pas les bandes de rolling-shutter, le scintillement localisé, la stabilisation, le bruit, le flou ou les problèmes de balance des blancs.
- Le navigateur doit prendre en charge MediaRecorder, Canvas captureStream, CanvasRenderingContext2D.filter et Web Audio.
- Le traitement se déroule en temps réel environ : garder BAYE ouvert et l'écran actif pendant l'opération.
- Les blocs d'export sont conservés en mémoire jusqu'à la création du fichier WebM. La limite de sortie et la durée courte sont donc conservées comme garde-fous.
- L'export WebM ne garantit pas une compatibilité avec tous les lecteurs vidéo externes.

## Cible d'évolution — 20 minutes

La cible produit est de traiter des vidéos jusqu'à 20 minutes. Elle n'est pas encore activée dans cette étape.

| Étape | Durée maximale visée |
|---|---:|
| Actuelle | 2 minutes |
| Étape suivante | 5 minutes |
| Étape suivante | 10 minutes |
| Étape suivante | 15 minutes |
| Cible | 20 minutes |

Chaque palier doit être validé sur navigateur et sur appareil Android réel avant d'augmenter la limite. Avant d'ouvrir la cible de 20 minutes, l'export devra être repensé pour éviter de garder un fichier long complet en mémoire, et les limites de taille/qualité de sortie devront être définies et testées. Aucune durée supérieure n'est annoncée comme opérationnelle avant ces preuves.

## Garde-fous

- Aucun nouveau fournisseur, secret, plan payant ou appel réseau n'est requis.
- Le fichier est conservé localement dans le navigateur ; seule l'URL d'objet locale est utilisée pour la prévisualisation et le téléchargement.
- Les limites de taille, de durée et de sortie sont appliquées avant et pendant le traitement.
- L'interface n'annonce une correction terminée qu'après la création d'un Blob vidéo non vide.
- L'algorithme limite le gain et réinitialise sa référence lors des changements de scène importants afin de réduire les variations artificielles.

## Validation requise

Les tests unitaires couvrent la mesure de luminance, les variations de luminosité, le changement de scène, les intensités choisies, les images noires, les blocs d'enregistrement et les limites déclarées. Ils ne remplacent pas un test vidéo physique sur Samsung/Android avec une vraie vidéo comportant du scintillement et de l'audio.
