# Guide des auteurs d'exercices Python

Ce guide s'adresse à la personne qui rédige les exercices d'une part du parcours Python. Le format est décrit dans `docs/CONTENU.md`, la répartition dans `docs/REPARTITION.md`.

## 1. Trouver l'identifiant d'une compétence

1. Ouvrez `docs/REPARTITION.md` : votre part y liste ses compétences, avec leur identifiant (colonne « Id »).
2. Les identifiants sont ceux du catalogue gi-v1 (`docs/COMPETENCES_PYTHON.md`).
3. Une compétence marquée « groupe » dans `docs/REPARTITION.md` ne reçoit pas d'exercice : choisissez une de ses sous-compétences.

## 2. Créer sa branche

```powershell
git switch main
git pull
git switch -c contenu/<votre-part>-<votre-prenom>
```

Ne poussez jamais directement sur `main` : vous ouvrez une pull request (étape 5).

## 3. Copier un exemple

Partez d'un exemple qui existe déjà, par exemple `content/python/exercices/bases-entrees-sorties/python.bases-entrees-sorties.001.json` (qcm). Pour les autres types, `docs/CONTENU.md` montre un exemple de chaque type.

Créez vos fichiers dans le dossier de votre part :

- `content/python/exercices/<votre-part>/python.<votre-part>.<nnn>.json`, un fichier par exercice, numérotés sans trou à partir de 001 ;
- pour un exercice de type `code`, la solution : `content/python/solutions/python.<votre-part>.<nnn>.py`.

Le nom du fichier doit être exactement l'identifiant suivi de `.json`.

## 4. Vérifier avec `npm run content:check`

```powershell
npm run content:check
```

- **Erreur** (`ERREUR ...`) : le contenu est refusé. Corrigez le fichier indiqué ; le message précise le champ ou la règle.
- **Avertissement** (`AVERTISSEMENT ...`) : à traiter avant la fin de votre part (compétence sans exercice, moins de 3 exercices, aucun exercice de difficulté 1).
- Le rapport final donne le nombre d'exercices par compétence et par part.

Le vérificateur exécute vos solutions et vos sorties avec Python : un programme qui boucle, lit un fichier ou tente une connexion réseau est refusé.

## 5. Ouvrir une pull request

```powershell
git add content/python
git commit -m "contenu : part <votre-part>, <N> exercices"
git push -u origin contenu/<votre-part>-<votre-prenom>
```

Puis ouvrez une pull request vers `main` sur GitHub. Le contrôle automatique (`CI`) lance `npm run content:check` ; s'il échoue, lisez la section « Lire un échec du contrôle » de `docs/DEMARRAGE.md`.

## 6. Règles de qualité

- **Une seule notion par exercice.** Si l'énoncé demande deux choses, coupez-le en deux exercices.
- **Énoncés clairs** : phrases courtes, un seul objectif, vocabulaire vu dans le cours. Pas d'implicite.
- **Distracteurs plausibles** (qcm) : chaque mauvaise réponse doit correspondre à une erreur réelle d'un débutant (confondre `//` et `/`, oublier que les indices commencent à 0). Évitez « Erreur » sauf si c'est justement le sujet.
- **Explication qui enseigne** : elle dit pourquoi la bonne réponse est juste et quelle règle il faut retenir. Elle ne se contente pas de répéter la réponse.
- **Difficulté progressive** : pour chaque compétence, un exercice de difficulté 1 d'abord, puis 2 et 3.
- **Indices utiles** : ils guident sans donner la réponse.
- **Français correct**, sans abréviation ni anglicisme inutile. Le code reste en anglais quand c'est l'usage Python (`print`, `len`).
- **Aucun contenu copié** d'une source protégée (manuel, cours payant, site sous licence restrictive). Rédigez vos propres énoncés et programmes. Si vous réutilisez une idée d'un document libre, indiquez la source dans `explication`.
- **Solutions testées** : pour un exercice `code`, ajoutez au moins deux tests qui couvrent un cas courant et un cas limite (liste vide, zéro, chaîne d'un caractère).

## 7. Relecture

Le responsable relit chaque part avant fusion. Ce qui est signalé en relecture se corrige dans la même branche : ajoutez un commit, ne réécrivez pas l'historique.
