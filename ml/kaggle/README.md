# Entraînement simpleKT « Génie Informatique v1» (Kaggle)

Ce dossier contient le carnet `nexora_kt_genie_info_kaggle.ipynb`, qui entraîne le modèle de traçage des connaissances (KT) sur le jeu de données PTADisc, restreint aux cours de génie informatique. Il produit le dossier de modèle utilisé par le service `ml/nexora-kt-simplekt/` (`model-gi-v1/`).

## Données

- **PTADisc** (NeurIPS 2023), dépôt Hugging Face `whning0513/PTADisc`.
- Licence **CC BY-NC-SA 4.0** : usage non commercial, partage aux mêmes conditions, citation obligatoire.
- Les données brutes ne sont pas versionnées dans ce dépôt. Seul le modèle exporté (`model-gi-v1/`) l'est.

## Relancer l'entraînement sur Kaggle

1. Ouvrir le carnet dans Kaggle (Notebook, *Import Notebook*).
2. Panneau *Settings* : **Accelerator = GPU T4 x2** (ou P100), **Internet = On**.
3. Essai rapide : laisser `QUICK_TEST = True` (environ 15 minutes). Il vérifie le téléchargement, la préparation, le modèle et l'export.
4. Entraînement complet : mettre `QUICK_TEST = False`, puis *Save Version* → *Save & Run All (Commit)*. Le carnet tourne seul, jusqu'à 12 heures.
5. Onglet *Output* : télécharger `resultats_gi_v1.zip` et copier le contenu de `RESUME.txt`.

## Ce que produit le carnet

- Le carnet garde le premier essai de chaque étudiant sur chaque question.
- Répartition des étudiants : 70 % entraînement, 10 % validation, 20 % test.
- Export au format attendu par le service KT : `model.json`, `weights.npz`, `skills.json`, `questions.json`, `model_card.json`, `reference_predictions.json`, `examples.json`, `qualite_par_cours.json`, `inventaire.txt`, `RESUME.txt`.

## Mise en place locale

- Décompresser `resultats_gi_v1.zip` dans un dossier vide, puis copier les fichiers dans `ml/nexora-kt-simplekt/model-gi-v1/`.
- Le fichier `.zip` ne doit pas être commité (ignoré par `.gitignore` : `ml/**/*.zip`).
- Vérifier avec `python test_model.py model-gi-v1` depuis `ml/nexora-kt-simplekt/`.
