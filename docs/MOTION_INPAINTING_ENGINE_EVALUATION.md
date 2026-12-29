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
