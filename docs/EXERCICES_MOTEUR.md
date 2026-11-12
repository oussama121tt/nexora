# Moteur d'exercices (CAT.2)

Le moteur propose de vrais exercices, tirés de `content/python/exercices` (validés par `npm run content:check`), les corrige et envoie chaque résultat au modèle KT. La tutrice ne doit plus inventer d'exercice ni déclarer juste un code qu'elle n'a pas exécuté.

Le contenu n'est jamais modifié par le moteur (lecture seule).

## Routes (serveur)

| Route | Rôle |
|---|---|
| `POST /api/exercises/next` | Choisit et renvoie l'exercice suivant. Corps : `{ previous }` (identifiant de l'exercice précédent). |
| `POST /api/exercises/hint` | Renvoie l'indice de rang `rang` (0 = premier). |
| `POST /api/exercises/submit` | Corrige et enregistre dans KT. Corps : `{ id, submission_id, reponse }`. |
| `POST /api/kt/answer` | Étendu : `kc` (une compétence) **ou** `kcs` (une ou deux compétences), plus `exercise_id` optionnel. |
| `POST /api/chat` | Accepte `exerciseContext` (proposé, aucun, verdict) : ajouté au prompt pour ce tour seulement. |

Code d'erreur : `AUCUN_EXERCICE` (404) si aucune compétence du parcours n'a d'exercice ; `KT_UNAVAILABLE` (503) si le moteur KT est arrêté à la soumission (même `submission_id` au nouvel essai, donc pas de doublon).

## B2 — Règle de choix de l'exercice suivant

Fonction pure : `server/src/exercises/choose.ts`.

1. **Compétences retenues** : celles du parcours Python qui ont au moins un exercice.
2. **Groupe prioritaire**, dans cet ordre :
   - les **lacunes** (au moins 2 réponses et maîtrise < 0,60) qui ont un exercice ;
   - sinon les compétences **non évaluées** (aucune réponse) ;
   - sinon toutes les autres compétences retenues.
   Dans un groupe, c'est l'**ordre de l'arbre** (ordre des parts dans `content/python/parcours.json`, puis ordre de la compétence dans la part) qui décide. La première compétence du groupe est retenue.
3. **Exercice** : parmi les exercices de cette compétence, celui dont la chance de réussite prédite par KT est **la plus proche de 0,7**. Pour un exercice à deux compétences, la prédiction est celle de la question avec ses deux compétences. Sans prédiction (moteur KT arrêté), le premier exercice de la liste.
4. **Jamais deux fois de suite** : l'exercice `previous` est écarté, sauf s'il est le seul de sa compétence.

Motif renvoyé : `lacune`, `non-evaluee` ou `autre`. Si aucune compétence n'a d'exercice : pas de choix (404 `AUCUN_EXERCICE`).

**Limite observée.** Le modèle KT n'a de paramètre propre que pour les questions de son jeu d'entraînement (identifiants numériques). Un identifiant d'exercice inconnu reçoit la question neutre. Tous les exercices d'une même compétence ont donc, en pratique, la même prédiction, et la règle « la plus proche de 0,7 » ne départage que les exercices à deux compétences. Le choix reste donc déterminé par le groupe prioritaire et l'ordre de l'arbre. Pour que la règle joue pleinement, il faudrait un modèle entraîné sur ces questions.

## B3 — Correction par type

| Type | Où | Règle |
|---|---|---|
| `qcm` | serveur | Index de la bonne réponse. |
| `sortie` | serveur | Sortie normalisée : fins de ligne unifiées, espaces de fin de ligne et lignes vides de fin ignorés. Casse respectée. Une des réponses acceptées suffit. |
| `completer` | serveur | Espaces réduits aux bords et entre les mots. Casse respectée (Python distingue `True` et `true`). Réponse vide refusée. |
| `code` | navigateur (Pyodide) puis serveur | Le worker exécute les épreuves ; le navigateur compare chaque sortie à une empreinte SHA-256. Le serveur reçoit `{ reussies, total }` et vérifie seulement que `total` est le nombre d'épreuves de l'exercice. |

**Réponses jamais exposées avant soumission.** La vue envoyée au navigateur (`server/src/exercises/publicView.ts`) ne contient ni `bonne`, ni `reponses`, ni `explication`, ni solution, ni valeur attendue. Pour un exercice de code, elle contient les entrées des épreuves et, pour chaque valeur attendue, une **empreinte SHA-256 salée par l'identifiant de l'exercice**. La forme comparée est la forme canonique JSON (clés triées, sans espaces), identique côté Python (`json.dumps(sort_keys=True, separators=(',', ':'))`) et côté serveur. La bonne réponse, la solution et l'explication ne sortent qu'après soumission.

Ce qui est accepté : pour un petit résultat (un entier, un mot), un étudiant motivé peut retrouver la valeur attendue par essais. L'étudiant peut aussi tricher en envoyant un compte de réussites faux. C'est accepté pour un outil d'apprentissage.

## B3 — Isolement de Pyodide

- Fichier : `client/src/exercises/pyodide.worker.ts`. Worker dédié, sans accès au DOM.
- Chargé **au premier exercice de code affiché** (`CodeGrader.precharger`), jamais avant.
- Fichiers servis par le projet, sans CDN : `scripts/copy-pyodide.mjs` copie dans `client/public/pyodide/` les fichiers du paquet `pyodide@314.0.7` (version exacte, publiée depuis plus de 14 jours). Le dossier est généré et ignoré par git. Le script tourne avant `dev` et `build`.
- Avant chaque exécution, le prélude Python bloque l'import de `js`, `pyodide`, `pyodide_js`, `pyodide.http`, `micropip`, `socket`, `ssl`, `urllib`, `http`, `subprocess`, `ctypes`, `multiprocessing`.
- Délai de 5 s pour la notation entière (épreuves comprises). Au dépassement, le thread principal **arrête le worker** et le résultat compte comme échoué. Le worker suivant recharge Pyodide.
- Le code de l'étudiant ne reçoit aucune donnée du serveur : seulement les entrées des épreuves.

## B4 — Enregistrement KT

Chaque soumission envoie au modèle KT : la ou les compétences de l'exercice (une ou deux), juste ou faux, l'identifiant de soumission (`submission_id`, idempotent) et l'identifiant de l'exercice (question). Le chemin est partagé avec `/api/kt/answer` (`server/src/kt/record.ts`).

## B5 — Interface

- Carte dans le fil de discussion (`client/src/exercises/ExerciseCard.ts`) : énoncé, code, zone de réponse selon le type, **Valider**, **Indice**. Après soumission : verdict *Juste !* ou *Pas tout à fait.*, bonne réponse (si faux), explication, compétences à renforcer, **Exercice suivant**.
- Éditeur de code à police fixe, **Tab** insère quatre espaces au curseur.
- Bouton **Exercice** permanent, à côté du champ de message.
- Tableau 3D : titre « Exercice », énoncé court, code (six lignes au plus), format `[board]` existant.

## B6 — Tutrice

- **Demande d'exercice** : détection simple (`client/src/exercises/intent.ts`) : le mot « exercice » ET une formule de demande (donne, propose, veux, autre, encore, nouveau, suivant…). « J'ai fait un exercice, il est juste ? » n'en est pas une.
- Le client propose l'exercice (`/api/exercises/next`), et le contexte `offered` (énoncé, code, propositions, sans réponse) part avec le message. La tutrice le présente au lieu d'en inventer un.
- **Après soumission**, la tutrice reçoit le contexte `verdict` : juste ou faux (établi par le système), compétence, explication, lacunes à jour. Elle commente et **ne contredit jamais le verdict**.
- **Aucun exercice** : contexte `none`, la tutrice le dit simplement.
- Prompt système (`server/prompts/system.fr.md`, section « Exercices ») : pas d'exercice inventé ; verdict jamais contredit ; ne jamais déclarer correct un code non exécuté, proposer de le vérifier par un exercice ; questions sur les lacunes répondues à partir du bloc « Profil » seulement.

## B7 — Questions sur les lacunes

Le bloc « Profil » ajouté au prompt donne, pour chaque lacune, la maîtrise **et le nombre de réponses**, avec la règle : au moins 2 réponses et une maîtrise inférieure à 60 %. Une compétence sans réponse n'est jamais une lacune. La tutrice répond à partir de ces données seulement.

## Vérification

- Serveur : `server/src/exercises/*.test.ts`, `server/src/routes/exercises.test.ts` (lacune après deux erreurs, KT arrêté, idempotence, réponses cachées).
- Client : `client/src/exercises/exercises.test.ts` (intention, notation avec worker simulé : succès, échec, délai, erreur ; carte ; flux).
- Scénario de bout en bout : `client/e2e/exercises.spec.ts`.

## Fichiers

- `server/src/exercises/` : `bank.ts` (lecture), `choose.ts` (règle B2), `grade.ts` (correction), `publicView.ts` (vue publique), `tutorContext.ts` (contexte de la tutrice).
- `server/src/routes/exercises.ts`, `server/src/kt/record.ts`.
- `client/src/exercises/` : `ExerciseFlow.ts`, `ExerciseCard.ts`, `grader.ts`, `pyodide.worker.ts`, `api.ts`, `intent.ts`, `types.ts`, `exercises.css`.
