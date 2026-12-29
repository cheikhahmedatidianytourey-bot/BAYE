# BAYE MOTION — conception d'un détecteur détenu par BAYE

Date : 29 décembre 2026  
Branche cible : `feat/motion-auto-watermark-cleanup-2026-12-27`  
Statut : conception technique ; aucun modèle entraîné ou exécuté.

## Décision actuelle

BAYE ne dispose pas encore d'un détecteur sémantique de filigranes visibles. Les modules présents produisent des candidats heuristiques, des masques synthétiques ou des plans de suivi ; ils ne prouvent pas qu'une région est un filigrane et ne doivent pas déclencher une reconstruction automatique.

La voie à privilégier est un détecteur développé et contrôlé par BAYE, entraîné uniquement avec des ressources dont les droits sont établis. Cette décision ne signifie pas qu'un modèle est déjà disponible, ni que l'entraînement est réalisable gratuitement sur le matériel actuel.

## Inventaire réutilisable

- `scripts/motion-synthetic-dataset.js` : images SVG synthétiques, masques géométriques et partitions train/validation/test. Pas d'images réelles, pas de modèle.
- `scripts/motion-synthetic-sequences.js` : séquences raster synthétiques PNG avec cas fixe, mobile, intermittent, négatif et changement de scène ; partitions au niveau séquence.
- `scripts/motion-png-dataset-adapter.js` : validation stricte de masques PNG binaires et chargement des prédictions indépendantes ; ne génère aucune prédiction.
- `scripts/motion-mask-evaluator.js` : calcul des métriques de masques ; ne détecte rien.
- `src/motion-overlay-candidate-detector.js` : heuristique de stabilité temporelle, susceptible de confondre un élément de décor fixe avec un filigrane.
- `src/motion-auto-cleanup-core.js` : suivi et planification de zones, exigeant un contrat de provenance sémantique déclaré ; les champs déclarés ne constituent pas une preuve cryptographique.

## Architecture cible, par étapes

1. **Sources autorisées** : corpus détenu par BAYE ou autorisé explicitement. Enregistrer hors dépôt public la provenance et la preuve d'autorisation. Ne jamais collecter de vidéos tierces sans autorisation.
2. **Générateur contrôlé** : superposer des filigranes artificiels aux images autorisées : texte, logos de test BAYE, motifs géométriques, tailles, rotations, opacité, couleurs, compression, mouvement et intermittence. Produire en même temps le masque exact. Le générateur doit conserver la relation entre les images sources pour que les partitions soient séparées par source/clip.
3. **Annotations de protection** : annoter les textes et logos légitimes, sous-titres, visages et objets à conserver. Une zone protégée ne doit jamais être transformée en cible uniquement parce qu'elle ressemble à un filigrane.
4. **Détecteur** : modèle de segmentation produisant une carte de probabilité et un masque ; classifier le type de région et exposer l'incertitude. Aucune simple classification globale d'image ne suffit.
5. **Validation indépendante** : séparer les partitions par vidéo source, gel du modèle et des seuils avant le test aveugle. Le corpus synthétique vérifie les formats et les cas contrôlés, mais ne remplace pas le test sur vidéos réelles autorisées.
6. **Suivi temporel** : suivre les masques image par image ; réinitialiser à chaque changement de scène ; ne pas interpoler les régions absentes ; bloquer les ambiguïtés et les faux positifs critiques.
7. **Reconstruction et export** : étape distincte, désactivée tant que la segmentation et la reconstruction ne sont pas validées. Conserver les pixels hors masque, préserver l'original, contrôler audio, durée, cadence, résolution et décodage final.

## Contrat de sortie envisagé

Chaque prédiction devra au minimum contenir :

- identifiant de clip et d'image, dimensions et empreinte du média ;
- identifiant/version et hash du modèle réellement chargé ;
- masque de segmentation avec dimensions identiques à l'image ;
- scores et calibration, classes prédites et indicateurs d'incertitude ;
- version de configuration, seuils et empreinte de l'artefact de prédiction ;
- état des régions protégées et décision explicite de revue humaine.

Les métadonnées ne suffisent pas à prouver l'identité du modèle. La chaîne d'exécution devra lier le hash du modèle chargé, la configuration, l'entrée et la sortie dans un manifeste vérifiable. Une provenance manquante ou incohérente doit bloquer la chaîne.

## Garde-fous obligatoires

- Aucun téléchargement de checkpoint, dépôt de modèle ou dataset externe dans cette étape.
- Aucun appel API, fournisseur, service cloud GPU, abonnement ou dépense ; coût cible 0 FCFA.
- Aucun entraînement avant preuve d'un environnement réellement disponible, gratuit et suffisamment performant.
- Aucun nettoyage de médias sans autorisation établie.
- Original toujours conservé ; export dans un nouveau fichier.
- En cas d'incertitude, d'absence de modèle, de masque invalide, de changement de scène ou de faux positif critique : arrêt sans modification.
- Ne pas annoncer une précision, une latence, une autonomie ou une compatibilité Android sans mesures reproductibles.

## Portes de validation

| Porte | Preuve nécessaire | État |
|---|---|---|
| G0 — données | sources et droits documentés, partition sans fuite | partiel : générateur synthétique uniquement |
| G1 — entraînement | runtime local gratuit, versions épinglées, entraînement reproductible | bloqué : runtime non sélectionné |
| G2 — segmentation | prédictions PNG valides, métriques indépendantes et test aveugle | bloqué : aucun modèle |
| G3 — temporalité | suivi sur clips réels autorisés, changements de scène et faux positifs contrôlés | bloqué |
| G4 — reconstruction | qualité visuelle, préservation hors masque et audio | bloqué |
| G5 — Android | mesure sur le Samsung cible, mémoire, latence, stabilité hors ligne | bloqué |
| G6 — export | lecture du fichier final, durée/cadence/audio/résolution vérifiés | bloqué |

## Prochaine action technique

Avant d'écrire un entraînement, établir un inventaire de l'environnement gratuit réellement disponible (ordinateur/téléphone, RAM, stockage, CPU, éventuel accélérateur et versions logicielles) et sélectionner une pile d'entraînement dont les licences et la compatibilité sont démontrées. En l'absence de ressources suffisantes, conserver le générateur et l'évaluateur comme infrastructure de test et documenter le blocage plutôt que simuler un modèle.

## Statut honnête

- Générateur synthétique : intégré ; couverture synthétique limitée.
- Évaluateur de masques : intégré ; il évalue des prédictions externes.
- Détecteur sémantique BAYE : prévu, non implémenté, non entraîné, non testé.
- Reconstruction vidéo et export nettoyé : non opérationnels.
- Validation sur vidéo réelle autorisée et Samsung : non effectuée.
