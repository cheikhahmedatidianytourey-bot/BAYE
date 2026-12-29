# BAYE MOTION — protocole d'évaluation des détecteurs de filigranes

Date : 29 décembre 2026  
Branche : `feat/motion-auto-watermark-cleanup-2026-12-27`  
Statut : protocole proposé, non encore exécuté sur un détecteur réel.

## 1. Objet et limites

Ce protocole définit comment comparer un détecteur local de filigranes visibles avant toute intégration au pipeline de nettoyage. Il ne constitue ni un résultat expérimental, ni une certification, ni une autorisation de supprimer automatiquement des pixels.

Les essais portent exclusivement sur des vidéos détenues par BAYE ou pour lesquelles une autorisation de traitement et d'évaluation est établie. Les vidéos de tiers sans autorisation ne doivent pas être collectées ou utilisées.

Aucun modèle, poids ou dataset externe n'est approuvé par ce document. Aucun téléchargement, appel fournisseur, abonnement ou coût n'est requis pour définir le protocole.

## 2. Unité d'évaluation et vérité terrain

L'unité principale est le **clip indépendant**, et non chaque image d'une même vidéo. Les images d'un clip restent toujours dans la même partition afin d'éviter les fuites entre entraînement, réglage et test.

Pour chaque clip, conserver :
- un identifiant pseudonyme stable et le SHA-256 du fichier source ;
- la provenance et la preuve d'autorisation, conservées hors des journaux publics ;
- le conteneur, les codecs, la résolution, la cadence, la durée et le nombre d'images évaluées ;
- les changements de scène et les intervalles temporels du filigrane ;
- les masques de référence image par image, annotés ou relus par une personne ;
- les régions légitimes à préserver : logos de scène, sous-titres, panneaux, textes utiles, visages, objets et éléments graphiques.

Les annotations doivent distinguer au minimum : filigrane fixe, mobile, intermittent, semi-transparent, texte, logo, absence de filigrane et élément légitime ressemblant à un filigrane. Les désaccords d'annotation sont consignés ; une zone ambiguë ne devient pas une vérité terrain certaine par défaut.

Les masques de référence sont indépendants des sorties du modèle. Le jeu de test final reste gelé et n'est jamais utilisé pour entraîner le modèle, choisir ses seuils ou sélectionner les exemples.

## 3. Séparation des données

Créer trois partitions sans recouvrement de source :
1. **Entraînement** : uniquement si BAYE entraîne ou adapte un modèle.
2. **Validation** : choix des paramètres, du seuil et des règles de post-traitement.
3. **Test aveugle** : mesure finale, après gel du modèle et des paramètres.

La séparation s'effectue par vidéo source, et si nécessaire par créateur, scène, session de capture ou origine du média. Deux extraits provenant du même fichier original ne peuvent pas être placés dans des partitions différentes.

Le corpus synthétique BAYE sert à vérifier les formats, les masques et les comportements contrôlés. Il ne remplace jamais un test aveugle sur des vidéos réelles autorisées. Les résultats synthétiques et réels doivent être rapportés séparément.

## 4. Mesures obligatoires

Les mesures sont calculées à la fois au niveau **pixel**, **objet/zone**, **image** et **clip**. Les moyennes seules ne doivent pas masquer les échecs par catégorie.

### 4.1 Segmentation pixel

Pour les pixels du masque :
- TP : pixel de filigrane correctement détecté ;
- FP : pixel non-filigrane marqué comme filigrane ;
- FN : pixel de filigrane manqué ;
- TN : pixel non-filigrane correctement laissé intact.

Formules :
- Précision = TP / (TP + FP)
- Rappel = TP / (TP + FN)
- IoU = TP / (TP + FP + FN)
- Dice = 2 TP / (2 TP + FP + FN)
- Taux de faux positifs pixel = FP / (FP + TN)

Les dénominateurs nuls sont signalés « non défini », jamais convertis silencieusement en 0 ou 1. Le rapport précise si les métriques sont micro-moyennées sur tous les pixels ou macro-moyennées par clip.

### 4.2 Détection d'objets/zones

Une prédiction est associée à une annotation selon une règle IoU définie avant le test. Rapporter précision, rappel, F1, faux positifs par image et faux négatifs par clip. Le seuil d'association est fixé dans la configuration d'évaluation et ne doit pas être ajusté après lecture des résultats du test aveugle.

### 4.3 Faux positifs critiques

Compter séparément les éléments légitimes que le système propose à tort de supprimer :
- sous-titres et légendes ;
- textes présents dans la scène (panneaux, enseignes, documents) ;
- logos appartenant à la scène ou à l'auteur ;
- visages, objets et détails de décor ;
- éléments de l'interface ou graphiques utiles.

Un faux positif sur un élément à préserver est un événement critique, même si le score global pixel reste élevé. Publier les exemples anonymisés et leur catégorie lorsque les droits le permettent.

### 4.4 Qualité temporelle

Mesurer :
- taux de clips où le filigrane est détecté sur tous les intervalles annotés ;
- taux de perte et de réapparition entre images ;
- stabilité des limites de masque et du suivi ;
- erreurs lors des déplacements, apparitions/disparitions et changements de scène ;
- détections fantômes dans les images sans filigrane.

Ne jamais interpoler une détection à travers un changement de scène sans nouvelle preuve. Les résultats par clip et par type de mouvement sont obligatoires.

### 4.5 Confiance et calibration

La confiance du modèle n'est pas une probabilité de justesse tant qu'elle n'a pas été calibrée. Mesurer la fiabilité par tranches de confiance (courbe de calibration, erreur de calibration si calculable) sur la validation, puis geler le calibrateur avant le test.

Le seuil BAYE actuel de 0,98 est une règle de filtrage, pas une preuve que la précision réelle atteint 98 %. Le rapport doit afficher les métriques observées et leurs intervalles de confiance, sans assimiler score du modèle et précision.

## 5. Performance et compatibilité locale

Sur chaque environnement cible, mesurer séparément :
- temps de chargement du modèle ;
- latence par image et par clip (médiane, p95, maximum) ;
- images traitées par seconde ;
- mémoire maximale (RAM et mémoire accélérateur si disponible) ;
- taille des poids et stockage temporaire ;
- consommation énergétique si une mesure fiable est disponible ;
- comportement hors ligne après installation ;
- stabilité sur clips longs et gestion des limites mémoire.

Les mesures de poste de développement ne valent pas preuve Android. Les résultats sur le Samsung cible doivent être recueillis sur l'appareil réel, avec version OS, modèle d'appareil, mode CPU/accélérateur, résolution et configuration consignés. Aucun résultat de benchmark synthétique ne doit être présenté comme performance du téléphone.

## 6. Matrice minimale de scénarios

Le jeu d'évaluation doit couvrir, séparément :
- clips sans filigrane ;
- filigrane fixe en coin ;
- filigrane centré ou répété ;
- filigrane mobile ou animé ;
- apparition/disparition intermittente ;
- transparence et faible contraste ;
- changements de scène ;
- mouvement de caméra et mouvement du sujet ;
- logos, sous-titres et textes légitimes à conserver ;
- résolutions, cadences, codecs et durées variés.

Pour chaque catégorie, rapporter le nombre de clips indépendants, d'images évaluées et de zones annotées. Signaler les catégories insuffisamment représentées ; ne pas généraliser à celles-ci.

## 7. Règles de décision

Un candidat ne peut passer au stade d'intégration que si tous les contrôles suivants sont documentés :

1. **Droits** : licence compatible et vérifiée pour le code, les poids, le modèle de base, les données d'entraînement, les dépendances et les usages prévus par BAYE.
2. **Sécurité** : fichiers de modèle inspectés, formats et chargeurs maîtrisés, dépendances minimales, aucune exécution de code arbitraire non auditée.
3. **Qualité** : résultats du test aveugle, métriques par catégorie et intervalles de confiance publiés ; les faux positifs critiques sont analysés individuellement.
4. **Temporalité** : comportement validé sur les filigranes fixes, mobiles, intermittents et changements de scène couverts par le périmètre revendiqué.
5. **Ressources** : exécution locale gratuite et stable démontrée sur l'appareil cible, sans appel réseau implicite.
6. **Reproductibilité** : versions, hash des poids, configuration, corpus, scripts, environnement et commande d'exécution archivés.
7. **Revue humaine** : tout cas ambigu, hors distribution ou de confiance insuffisante est bloqué et soumis à confirmation ; aucun nettoyage automatique ne part d'une simple heuristique.

Aucun seuil universel de précision, IoU ou latence n'est inventé dans ce document. Les seuils d'acceptation chiffrés devront être approuvés avant l'ouverture du test aveugle, selon les risques et le périmètre d'usage. Une exigence de précision doit être accompagnée de son intervalle de confiance et d'un nombre suffisant de prédictions indépendantes ; « 0 faux positif observé » sur quelques exemples n'est pas une preuve de risque nul.

## 8. Artefacts à produire pour chaque candidat

Chaque évaluation doit archiver :
- fiche d'identité du modèle et revue complète des licences/provenances ;
- SHA-256 des poids et des fichiers de configuration ;
- version du code et des dépendances ;
- manifeste du corpus et partitions, avec identifiants pseudonymes ;
- résultats bruts par clip, image et catégorie ;
- matrice de confusion, précision, rappel, IoU, Dice, F1 et intervalles de confiance ;
- liste des faux positifs critiques et faux négatifs ;
- rapport de performance local et Android ;
- décision signée : accepté pour prototype, accepté sous conditions, rejeté ou données insuffisantes.

Ne jamais publier les vidéos privées, les preuves d'autorisation, les secrets ou les données personnelles dans les artefacts publics du dépôt.

## 9. Statut actuel

- Protocole : **documenté, non exécuté**.
- Détecteur sémantique : **non sélectionné, non intégré, non testé**.
- Corpus synthétique : **utile pour tests contrôlés**, non représentatif à lui seul.
- Évaluation réelle autorisée : **à constituer**.
- Nettoyage automatique et export vidéo : **bloqués** jusqu'à validation indépendante du détecteur, de la reconstruction, de l'audio et du fichier final.

Cette note ne modifie pas le moteur d'exécution. Elle n'autorise ni téléchargement de modèle, ni dépense, ni appel fournisseur, ni fusion, ni déploiement Render.


## 10. Évaluateur local de masques — première implémentation

Les fichiers `scripts/motion-mask-evaluator.js` et `scripts/motion-mask-evaluator.test.js` fournissent une première implémentation locale, sans dépendance externe ni appel réseau.

Commande :
```bash
npm run motion:evaluate -- ./artifacts/motion-evaluation-input.json ./artifacts/motion-evaluation-report.json
```

Le fichier d'entrée JSON doit contenir un tableau `frames`. Chaque entrée décrit une image annotée :
```json
{
  "objectIouThreshold": 0.75,
  "frames": [
    {
      "clipId": "clip-authorise-001",
      "category": "fixed",
      "width": 3,
      "height": 2,
      "truthMask": [0, 1, 1, 0, 0, 0],
      "predictedMask": [0, 1, 0, 0, 1, 0],
      "protectedMask": [1, 0, 0, 0, 0, 0]
    }
  ]
}
```

Les masques sont des tableaux row-major de valeurs binaires `0`, `1` ou `255`, de longueur exactement égale à `width × height`. `truthMask` est l'annotation de référence ; `predictedMask` est la prédiction évaluée ; `protectedMask` est facultatif et marque les pixels légitimes à préserver. Les données d'entrée doivent être vérifiées et autorisées ; ne pas y inclure de vidéo privée ou de données personnelles.

Le rapport fournit :
- TP, FP, FN, TN, précision, rappel, IoU, Dice et taux de faux positifs pixel ;
- intervalles de Wilson à 95 % pour précision et rappel pixel (sans prétendre corriger la dépendance entre pixels) ;
- détection d'objets par composantes connexes 8-voisins et appariement IoU glouton ;
- résultats par catégorie et par clip ;
- images sans filigrane avec alarme, violations des masques de protection et détection des images positives par clip.

**Limites :** l'évaluateur ne lit pas encore directement les PNG du corpus, n'exécute aucun détecteur, ne produit aucun masque de prédiction et n'évalue ni la reconstruction, ni la qualité visuelle, ni l'audio, ni l'export. Il évalue seulement les tableaux de masques fournis. Les métriques calculées sur le corpus synthétique ne constituent pas une validation réelle du détecteur. Les intervalles pixel ne doivent pas être interprétés comme des intervalles indépendants au niveau clip.

Statut de cette implémentation : **code ajouté ; exécution CI et tests à confirmer**. Aucun modèle n'est approuvé et le nettoyage automatique reste bloqué.

## 11. Adaptateur du corpus PNG vers l'évaluateur

Le script `scripts/motion-png-dataset-adapter.js` lit les masques PNG RGBA opaques noir/blanc du corpus et les fichiers de prédiction fournis séparément. Il vérifie la signature PNG, les CRC des chunks, l'ordre IHDR/IDAT/IEND, les dimensions, le format RGBA 8 bits non entrelacé, les filtres PNG pris en charge, l'opacité et les valeurs binaires. Les fichiers trop volumineux, incomplets, corrompus ou de dimensions incompatibles sont rejetés.

Commande :

```bash
npm run motion:sequences -- ./artifacts/motion-sequences 25 8
npm run motion:evaluate-png -- ./artifacts/motion-sequences ./artifacts/motion-predictions test ./artifacts/motion-test-report.json
```

Les prédictions doivent exister sous la même arborescence de partition et de séquence, avec le nom `frame-NNN.prediction.png`, par exemple :

```text
motion-predictions/
  test/
    sequence-00017/
      frame-000.prediction.png
      frame-001.prediction.png
```

Chaque prédiction doit être un PNG RGBA 8 bits, opaque, dont chaque pixel est noir (0) ou blanc (255), avec exactement les dimensions du masque de référence. Le choix explicite de la partition (`train`, `validation` ou `test`) empêche de mélanger silencieusement les partitions ; la partition par défaut de la commande est `test`.

**Échec fermé :** une prédiction manquante, un fichier PNG invalide, une métadonnée incohérente ou une différence de dimensions arrête l'évaluation. L'adaptateur ne crée jamais une prédiction de remplacement et n'assimile jamais automatiquement le masque de vérité terrain à une sortie de détecteur.

**Limite actuelle :** aucun détecteur BAYE ne produit encore ces masques de prédiction. Cette étape connecte les artefacts PNG à l'évaluateur lorsque des prédictions indépendantes sont disponibles ; elle ne détecte aucun filigrane, ne nettoie aucune image et ne constitue pas une validation de détecteur. Les tests automatisés utilisent de petites fixtures synthétiques et ne prouvent pas la performance sur vidéo réelle ni sur Samsung.
