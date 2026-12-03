# Knowledge Tracing (simpleKT) — lien avec la tutrice 3D

Statut : **test**. Le moteur par défaut est le modèle **Génie Informatique v1** (`model-gi-v1/`), entraîné sur
PTADisc. L'ancien modèle ASSISTments (`model/`, noms anglais) reste disponible en secours (voir plus bas).

## Pièces

| Pièce | Rôle |
|---|---|
| `ml/nexora-kt-simplekt/` | Service Python (NumPy seulement), `app.py`. Port par défaut 8765 |
| `ml/nexora-kt-simplekt/model-gi-v1/` | Modèle gi-v1 : `weights.npz`, `model.json`, `skills.json`, `skills.fr.json`, `concepts.fr.json`, `RESUME.txt`, `model_card.json`, `knowledge_point_all.csv` |
| `ml/kaggle/` | Carnet d'entraînement Kaggle et README (source et licence des données) |
| `scripts/kt.mjs` + script npm `kt` | Lance le service sans navigateur (`npm run kt`) |
| `server/src/kt/` | Client HTTP du service, catalogue (`catalogue.ts`), profil et parcours (`profile.ts`) |
| `server/src/routes/kt.ts` | Routes `/api/kt/*` |
| `server/db/migrations/004_kt_catalogue.sql`, `005_kt_concepts.sql` | Catalogue gi-v1 en base (additif) |
| `client/src/pages/mastery.ts` | Mon profil : compétences par parent, « À découvrir » replié |

## Modèle gi-v1

Source : PTADisc (NeurIPS 2023), jeu officiel Hugging Face `whning0513/PTADisc`. **Licence CC BY-NC-SA 4.0** :
usage non commercial, partage aux mêmes conditions, citation obligatoire.

Résultats (`model-gi-v1/RESUME.txt`) :

- 62 cours, 236 819 601 réponses, 1 934 compétences, 104 224 questions annoncées.
- Test en mode NEXORA : AUC 0,7976, exactitude 0,8070, ECE 0,0040 (température 1,00).
- Test avec les questions PTADisc : AUC 0,8589 ; référence « taux moyen de la compétence » : AUC 0,5797.
- AUC par cours : entre 0,77 et 0,87 pour les plus gros cours (Python : 0,7992 sur 5,74 M réponses de test).

Cours les plus faibles (AUC sous 0,68) :

| Cours | AUC |
|---|---|
| Practice_of_statistics | 0,656 |
| Object_oriented_analysis_and_design | 0,658 |
| Problem_solving_fundation | 0,663 |

Deux cours n'ont pas d'AUC : Data_visualization et Software_requirement_analysis_and_design.

Limites : noms d'origine chinoise, étudiants chinois, mode sans identifiant de question (le fichier
`questions.json` du zip est vide), licence non commerciale.

## Compétences : noms français et parents

- `skills.fr.json` : 1 934 compétences avec nom chinois, nom français, cours français et slug PTADisc
  (traduction automatique, champs `machine_translated` et `uncertain`).
- `concepts.fr.json` : 521 compétences **parentes** absentes du catalogue du moteur (tous les ancêtres),
  issues de `knowledge_point_all.csv` (même jeu PTADisc, même licence). Elles servent uniquement à nommer
  les groupes de « Mon profil » ; elles ne sont jamais envoyées au moteur.
- Le parcours Python (81 compétences et leurs 16 parents) a été relu ; aucune entrée n'y est douteuse.
  Les autres cours gardent leur marquage (173 entrées douteuses, dont le rattachement de 5 cours).
- Référence lisible : `docs/COMPETENCES_PYTHON.md`.

## Parcours

- Le parcours affiché est constant : `PARCOURS_SLUG = Python_programming` (`server/src/kt/catalogue.ts`).
- Seules les compétences de ce parcours sont proposées, répondues et analysées pour les routes `/api/kt/*`,
  le tableau de bord professeur et le bloc envoyé au tuteur.
- **Lacune** : compétence avec au moins **2 réponses** et une maîtrise **inférieure à 0,60**.
- **Non évaluée** : compétence du parcours sans aucune réponse. Elle apparaît dans « À découvrir » (replié
  dans Mon profil) et n'est jamais une lacune.
- Une compétence qui regroupe d'autres compétences n'est pas listée comme « à découvrir ».
- Au tuteur : au plus 5 lacunes, les plus faibles, noms français.

## Catalogue et retour à l'ancien modèle

- `KT_CATALOG` (serveur) : `gi-v1` (défaut) ou `assist09`. Seules les interactions du catalogue actif sont lues
  et envoyées au moteur.
- `KT_MODEL_DIR` (service, variable lue par `app.py`) : `model-gi-v1` (défaut) ou `model` pour l'ancien modèle
  ASSISTments. Pour revenir à l'ancien modèle : lancer le service avec `KT_MODEL_DIR=model` **et**
  régler `KT_CATALOG=assist09` côté serveur. Les deux réglages doivent correspondre.
- Les compétences gi-v1 sont stockées en base sous `gi-v1:<id>` (identifiant du moteur conservé dans `model_id`) :
  les identifiants des deux catalogues se chevauchent (68 identifiants en commun), d'où ce préfixe.

## Lancer

1. `npm run kt` (sert `http://127.0.0.1:8765`). Python : `KT_PYTHON`, sinon `.venv` du service, `py -3`, `python` ou `python3`, avec NumPy.
   Dossier du service : `KT_SERVICE_DIR` (prioritaire), sinon `ml/nexora-kt-simplekt`.
   Port : `KT_PORT` ; si vous le changez, réglez aussi `KT_URL` côté serveur.
   Modèle : `KT_MODEL_DIR` (défaut `model-gi-v1`).
2. Serveur `npm run dev:server` (`KT_URL`, défaut `http://127.0.0.1:8765` ; `KT_TIMEOUT_MS`, défaut 2000 ; `KT_CATALOG`, défaut `gi-v1`).
3. Client avec `?kt=1` ajouté à l'URL. Sans ce switch, aucun panneau et aucun code KT n'est exécuté.

**Redémarrage** : après toute mise à jour du modèle ou du catalogue, relancer `npm run kt` (le service charge
le modèle au démarrage) puis le serveur. Un service déjà lancé avec l'ancien modèle continue de servir
l'ancien modèle : les identifiants ne correspondent alors pas au catalogue gi-v1.

## Routes (`x-nexora-session` obligatoire, sauf `skills`)

| Méthode et route | Effet |
|---|---|
| `GET /api/kt/skills` | Compétences du parcours triées par nom + exemples |
| `POST /api/kt/answer` `{kc, correct}` | Ajoute une réponse. Renvoie `worked`, `gaps`, `candidate` |
| `POST /api/kt/predict` `{kc}` | Chance de réussite prédite (lecture seule) |
| `POST /api/kt/load-example` `{id}` | Remplace l'historique par celui d'un exemple |
| `POST /api/kt/reset` | Efface l'historique de la session |
| `GET /api/kt/profile` | Profil courant (travaillées, lacunes, points forts, non évaluées) |
| `GET /api/kt/catalogue?course=<slug>` | Catalogue du moteur (professeur et admin uniquement) |
| `GET /api/kt/debug-prompt` | Bloc injecté pour la session (hors production) |

Panne du service : `503 {"error":"service KT indisponible","code":"KT_UNAVAILABLE","reason":...}` avec
- `reason: "timeout"` : le service a répondu après `KT_TIMEOUT_MS` (panneau : « Service KT lent, nouvel essai… », un seul nouvel essai automatique) ;
- `reason: "unreachable"` : aucune réponse (service arrêté) ou réponse en erreur (panneau : « Service KT arrêté : lancer npm run kt »).

Les boutons du panneau restent actifs dans les deux cas. Une réponse n'est enregistrée que si le calcul a réussi.

## Temps de réponse (KT.4c)

Mesures sur le modèle gi-v1 (5 mesures par cas, historiques de 10, 100 et 199 réponses) :

| Historique | Moteur `/api/state` (médiane / max) | Serveur `GET /api/kt/profile` | Serveur `POST /api/kt/predict` |
|---|---|---|---|
| 10 réponses | 78 / 95 ms | 78 / 85 ms | 78 / 85 ms |
| 100 réponses | 94 / 95 ms | 98 / 101 ms | 86 / 92 ms |
| 199 réponses | 107 / 113 ms | 109 / 110 ms | 114 / 127 ms |

Objectif (moins de 500 ms) atteint dans tous les cas.

## Sécurité des réponses (SEC.1)

- Pour un **compte**, simpleKT ne lit que les réponses corrigées par le serveur (exercices, `docs/EXERCICES.md`).
  Le panneau `?kt=1` et `POST /api/interactions` répondent `403` à un compte (`KT_SELF_REPORT=demo`, défaut) ;
  ils restent utilisables en démonstration anonyme. `KT_SELF_REPORT=all` rétablit l'ancien comportement.
- Un pseudonyme anonyme ne peut pas commencer par `acct-` (préfixe réservé aux comptes).

## Règles

- Lacune : compétence du parcours avec au moins 2 réponses et maîtrise < 0,60. Point fort : ≥ 0,80.
- `n` = nombre de réponses sur la compétence, `ok` = nombre de réponses justes.
- Sessions en mémoire (mode `KT_STORE=memory`) : 500 réponses par session, 200 sessions, expiration 2 h.
  En mode Postgres, l'historique est en base (fenêtre de 199 réponses envoyée au moteur).
- Le prompt n'est enrichi qu'avec un profil déjà calculé : aucun appel au moteur pendant le chat.

## Bloc injecté (exemple, 5 lignes)

```
Profil de l'étudiant estimé par le moteur de Knowledge Tracing.
Lacunes : Affectation de séquences étendue (30 %), Listes (45 %).
Points forts : Dictionnaires (86 %).
Si la question s'y rapporte, commence par la lacune la plus faible, explique simplement et propose un exercice court.
Ne cite les pourcentages que si l'étudiant demande son niveau.
```

## Tests

- Serveur : `npm test` dans `server/` (règles de parcours, catalogue, profil).
- Client : `npm test` dans `client/` (Mon profil : regroupement, « À découvrir »).
- Modèle : `python test_model.py model-gi-v1` dans `ml/nexora-kt-simplekt/` (7 contrôles).
- e2e : `client/e2e/kt-parcours.spec.ts` (3 faux puis 3 justes ; vue professeur au milieu et à la fin ; captures).

## Limites connues

- Compétences parentes sans nom dans PTADisc (la racine `-1`) : nommées « Racine » et marquées douteuses.
- État en mémoire du serveur en mode `memory` : perdu au redémarrage.
- Les poids (`model-gi-v1/weights.npz`, 3,2 Mo) sont versionnés ; le zip Kaggle (`ml/**/*.zip`) ne l'est pas.
- Traductions automatiques : à relire hors parcours Python.
