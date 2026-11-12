# Format des exercices Python

Les exercices du parcours Python sont des fichiers JSON, un exercice par fichier :
`content/python/exercices/<part>/<id>.json`. Chaque part (voir `docs/REPARTITION.md`) a son dossier et son auteur.
Les solutions de référence des exercices de type `code` sont hors des fichiers d'exercice :
`content/python/solutions/<id>.py`.

Le vérificateur `npm run content:check` contrôle tout (format, compétences, réponses, solutions). Règles de rédaction : voir `docs/GUIDE_EXERCICES.md`.

## Champs communs

| Champ | Type | Obligatoire | Règle |
|---|---|---|---|
| `id` | texte | oui | `python.<part>.<nnn>`, par ex. `python.bases-entrees-sorties.001`. Le nom du fichier est `<id>.json`. |
| `competences` | liste de 1 ou 2 textes | oui | Identifiants gi-v1 de `docs/COMPETENCES_PYTHON.md`, du cours Python_programming, **jamais un groupe**, dans la part du dossier. |
| `type` | texte | oui | `qcm`, `sortie`, `completer` ou `code`. |
| `difficulte` | entier | oui | 1, 2 ou 3. |
| `enonce` | texte | oui | En français, non vide. |
| `code` | texte | selon le type | Programme affiché à l'élève (voir chaque type). |
| `indices` | liste de textes | oui (peut être vide) | Aides progressives, non vides. |
| `explication` | texte | oui | En français ; elle enseigne la notion, elle ne se contente pas de donner la réponse. |
| `auteur` | texte | oui | Nom de l'auteur ou de l'équipe. |

Un champ qui ne correspond pas au type est refusé (par ex. `choix` dans un exercice `code`).

## Type `qcm` (choix multiple)

Champs propres : `choix` (2 à 6 textes distincts) et `bonne` (index de la bonne réponse dans `choix`, à partir de 0).

```json
{
  "id": "python.bases-entrees-sorties.001",
  "competences": [
    "924248982081773568"
  ],
  "type": "qcm",
  "difficulte": 1,
  "enonce": "Que vaut l'expression 7 // 2 ?",
  "choix": [
    "3",
    "3.5",
    "4",
    "2"
  ],
  "bonne": 0,
  "indices": [
    "// donne le quotient de la division entière."
  ],
  "explication": "Avec //, Python garde seulement la partie entière de la division : 7 divisé par 2 vaut 3,5, et sa partie entière est 3.",
  "auteur": "Equipe NEXORA (exemple)"
}
```

## Type `sortie` (prédire la sortie)

Champs propres : `code` (obligatoire) et `reponses` (une ou plusieurs sorties acceptées, texte exact).
Le vérificateur **exécute** le code et vérifie que sa sortie est l'une des réponses acceptées.

```json
{
  "id": "python.bases-entrees-sorties.002",
  "competences": [
    "924248982081773568"
  ],
  "type": "sortie",
  "difficulte": 1,
  "enonce": "Quelle est la sortie de ce programme ?",
  "code": "a = 7\nb = 2\nprint(a // b)\nprint(a % b)",
  "reponses": [
    "3\n1"
  ],
  "indices": [
    "% donne le reste de la division."
  ],
  "explication": "La première ligne affiche le quotient entier, 3. La seconde affiche le reste, 1, car 7 = 2 × 3 + 1.",
  "auteur": "Equipe NEXORA (exemple)"
}
```

## Type `completer` (trou dans le code)

Champs propres : `code` (doit contenir le trou `___`) et `reponses` (valeurs acceptées pour le trou).

```json
{
  "id": "python.bases-entrees-sorties.003",
  "competences": [
    "924248982081773568"
  ],
  "type": "completer",
  "difficulte": 2,
  "enonce": "Remplacez le trou pour que le programme affiche 10.",
  "code": "x = ___\nprint(x * 2)",
  "reponses": [
    "5"
  ],
  "indices": [
    "Cherchez le nombre qui, doublé, donne 10."
  ],
  "explication": "x doit valoir 5 : x * 2 vaut alors 10. Un entier s'écrit directement, sans guillemets.",
  "auteur": "Equipe NEXORA (exemple)"
}
```

## Type `code` (écrire une fonction)

Champs propres : `fonction` (nom de la fonction Python, en minuscules), `tests` (au moins 2 tests : `entrees` = liste des arguments, `sortie` = valeur attendue).
La solution de référence est dans `content/python/solutions/<id>.py` ; le vérificateur l'exécute contre les tests, avec un délai de 5 s, sans réseau ni fichier.

```json
{
  "id": "python.bases-entrees-sorties.005",
  "competences": [
    "924249108116414464"
  ],
  "type": "code",
  "difficulte": 2,
  "enonce": "Écrivez la fonction initiale(mot) qui renvoie le premier caractère d'une chaîne.",
  "code": "def initiale(mot):\n    # votre code ici\n    pass",
  "fonction": "initiale",
  "tests": [
    {
      "entrees": [
        "Python"
      ],
      "sortie": "P"
    },
    {
      "entrees": [
        "ada"
      ],
      "sortie": "a"
    },
    {
      "entrees": [
        "x"
      ],
      "sortie": "x"
    }
  ],
  "indices": [
    "Les caractères d'une chaîne sont numérotés à partir de 0."
  ],
  "explication": "On accède à un caractère par son indice : mot[0] est le premier caractère de la chaîne.",
  "auteur": "Equipe NEXORA (exemple)"
}
```

Solution de référence correspondante (`content/python/solutions/python.bases-entrees-sorties.005.py`) :

```python
def initiale(mot):
    return mot[0]
```

## Exemple complet

La première part (`bases-entrees-sorties`) contient neuf exercices, trois compétences à trois exercices chacune :
`Entiers` (001 qcm, 002 sortie, 003 completer), `Chaînes de caractères` (004 sortie, 005 code, 006 qcm),
`print()` (007 completer, 008 sortie, 009 qcm). Les quatre types y sont présents.
