# NEXORA — modèle de Knowledge Tracing (simpleKT) et interface de test

Ce dossier contient uniquement le meilleur modèle de Deep Learning obtenu
(simpleKT, Transformer + plongements de Rasch, calibré) et une interface web
locale pour le tester. Rien d'autre n'est nécessaire que Python 3.10+ et NumPy.

## Lancer l'interface

```
pip install -r requirements.txt
python app.py
```

Le navigateur s'ouvre sur http://localhost:8765 (sous Windows : double-cliquer
`lancer_interface.bat`). Le serveur n'écoute que sur la machine locale.
Autre port : `python app.py --port 9000`.

Dans l'interface (style NEXORA) :
1. choisir la compétence travaillée : le modèle affiche la chance de réussite prédite ;
2. cliquer « Réussi » ou « Raté » : le profil de maîtrise se met à jour ;
3. les compétences sous 60 % apparaissent en rouge et sont listées comme lacunes,
   c'est ce que l'agent de détection transmettrait à l'agent d'adaptation ;
4. « Charger un étudiant de test » affiche le profil d'un vrai étudiant jamais vu à
   l'entraînement ; « Recommencer » remet tout à zéro.

## Vérifier le modèle

```
python test_model.py
```

Sept contrôles : probabilités valides, prédictions identiques à la livraison,
mises à jour dans le bon sens, absence de fuite d'information, calcul rapide
identique au calcul complet, temps de réponse (environ 15 ms par appel).

## Ce que fait le modèle

Entrée : la suite des réponses d'un étudiant (question, compétences, juste/faux, ordre).
Sorties :
- `predict_next(historique, question, compétences)` : probabilité de réussir la question ;
- `mastery(historique)` : maîtrise de chaque compétence, en probabilité ;
- `trace(historique)` : la prédiction faite avant chaque réponse.

```python
from kt.tracer import Tracer
kt = Tracer("model")
historique = [{"question": "51424", "kcs": ["1"], "correct": 1}]
kt.mastery(historique)["1"]
```

## Performances (test : 770 étudiants jamais vus, 55 207 réponses)

| Mesure | Valeur |
|---|---|
| AUC | 0,768 (3 graines : 0,768 ± 0,0004 ; publié pour simpleKT : 0,774) |
| Exactitude | 73,8 % |
| Log-loss | 0,532 |
| ECE (calibration) | 0,013 (0,060 avant calibration) |

À cette échelle (2 465 étudiants d'entraînement), la régression logistique Best-LR
reste légèrement devant (AUC 0,775) ; simpleKT est le meilleur des modèles profonds
testés (DKT : 0,750).

## Contenu

| Fichier | Rôle |
|---|---|
| `app.py` | Serveur local de l'interface (bibliothèque standard Python) |
| `web/index.html`, `web/nexora_logo.png` | Interface de test aux couleurs de NEXORA |
| `test_model.py` | Contrôles automatiques |
| `kt/` | Code du modèle (moteur NumPy, simpleKT, fonctions d'inférence) |
| `model/weights.npz`, `model/model.json` | Poids et configuration du modèle, température de calibration |
| `model/skills.json`, `model/questions.json` | Catalogue des 123 compétences et 17 737 questions connues |
| `model/examples.json` | Trois étudiants de test réels d'ASSISTments 2009 |
| `model/model_card.json` | Fiche du modèle : données, entraînement, métriques |

Limite : le modèle a été entraîné sur ASSISTments 2009 (mathématiques, compétences en
anglais). Pour NEXORA, il faudra le réentraîner sur les journaux de la plateforme avec
le pipeline `nexora-kt`.
