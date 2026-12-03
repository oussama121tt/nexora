# Exercices, banque enseignant, quiz et programmation (phase 2, livraisons 1 à 4)

Statut : **implémenté et testé** pour les quatre types `qcm`, `sortie`, `completer` et `code`.
Livraison 1 : exercices étudiant + simpleKT. Livraison 2 : banque d'exercices de l'enseignant (`/prof/exercices`).
Livraison 3 : quiz notés (`/evaluations`, `/prof/evaluations`). Livraison 4 : exercices de programmation Python
corrigés par exécution isolée (prototype Pyodide, limites ci-dessous).

## Ce que voit l'étudiant (`/exercices`)

- Les exercices **publiés** des matières auxquelles il est inscrit, groupés par compétence, avec un statut
  (À faire, À revoir, Réussi) et, par compétence, la maîtrise estimée par simpleKT ou, hors KT, un taux de réussite.
- La résolution (`/exercices?id=…`) : énoncé, code, choix, indices progressifs, validation, retour, explication
  (si la réponse est juste), maîtrise avant et après, « Voir la solution » (après une première réponse).
- Enseignant et administrateur : même page en aperçu, sans pouvoir répondre.

## Correction (serveur uniquement, `server/src/learning/grading.ts`)

| Type | Réponse envoyée | Règle |
|---|---|---|
| `qcm` | `{choice}` = position affichée | Les choix sont mélangés par étudiant (ordre stable) : la position est ramenée à l'indice d'origine |
| `sortie` | `{text}` | Fins de ligne unifiées, espaces de fin de ligne et lignes vides finales ignorés ; retour : première ligne différente |
| `completer` | `{text}` | Espaces autour ignorés ; les écritures équivalentes sont listées dans l'exercice |

Une réponse vide, trop longue (plus de 10 000 caractères) ou de mauvaise forme est refusée (400) et n'est pas une tentative.

## Lien avec simpleKT

- Chaque compétence de matière peut porter `kt_skill_id` (identifiant gi-v1). Les 53 compétences Python le portent.
- **Seule la première réponse évaluée** d'un étudiant à un exercice alimente simpleKT (`counted_for_kt`). Les
  tentatives suivantes sont enregistrées (historique, statistiques) sans modifier la maîtrise.
- La garantie est en base : numéro de tentative unique par (étudiant, exercice), `counted_for_kt` seulement pour la
  tentative 1, index unique partiel, verrou transactionnel par (étudiant, exercice).
- Si la compétence est reliée au modèle, une ligne `interactions` (source `exercice`) est écrite dans la même
  transaction que la tentative ; le profil est ensuite recalculé et la réponse renvoie la maîtrise avant et après.
- Service KT arrêté : la tentative et l'interaction sont enregistrées, la réponse indique `kt.status = unavailable`,
  et la maîtrise est recalculée à la prochaine lecture (vérifié : 58 % puis 67 % au retour du service).
- Matière sans compétence reliée : `kt.status = not_tracked`, aucune interaction, taux de réussite par compétence.

## Garanties d'enregistrement

- Chaque validation porte un `submission_id` (UUID). Le même identifiant renvoyé → `200` avec le même résultat,
  sans nouvelle ligne. Venant d'un autre étudiant ou pour un autre exercice → `409`.
- Six soumissions simultanées (dont deux identiques) → cinq tentatives numérotées 1 à 5, une seule comptée pour le KT
  (test d'intégration).
- La solution n'apparaît dans aucune réponse avant « Voir la solution », qui exige une première tentative.

## Sécurité du Knowledge Tracing (SEC.1)

Deux failles existaient avant cette livraison ; elles sont corrigées et testées :

1. **Usurpation** : en mode démonstration, un visiteur non connecté pouvait écrire dans l'historique d'un compte en
   envoyant l'en-tête `x-nexora-session: acct-<identifiant>`. Un pseudonyme anonyme commençant par `acct-` est
   désormais refusé (400).
2. **Auto-déclaration** : un étudiant connecté pouvait affirmer « juste » via `POST /api/interactions` ou le panneau
   KT (`/api/kt/answer`). Variable `KT_SELF_REPORT` :
   - `demo` (défaut) : ces routes répondent `403 SELF_REPORT_DISABLED` pour un compte ; elles restent ouvertes aux
     sessions de démonstration anonymes. **Pour un compte, simpleKT ne lit que les réponses corrigées par le serveur**
     (interactions reliées à une tentative d'exercice). Les anciennes réponses du panneau restent en base mais sont
     ignorées, y compris dans les compteurs du tableau enseignant.
   - `all` : comportement d'avant (utilisé par la suite e2e `KT_STORE=memory`).

## API (étudiant)

| Route | Effet |
|---|---|
| `GET /api/exercises?subject=&competency=` | Exercices visibles, statut, compétences (maîtrise ou réussite) ; jamais la solution |
| `GET /api/exercises/:id` | Énoncé, contenu (choix dans l'ordre de l'étudiant), indices, tentatives ; explication si réussi |
| `POST /api/exercises/:id/attempts` | `{submission_id, answer, hints_used, duration_ms}` → `201` (ou `200` si déjà reçue) |
| `POST /api/exercises/:id/solution` | Solution et explication ; `409 ANSWER_FIRST` sans tentative |
| `GET /api/me/attempts` | 50 dernières tentatives |

Codes : 400 validation ou type non corrigé, 401 non connecté, 403 non étudiant (réponse), 404 exercice hors de ses
matières, brouillon ou matière archivée, 409 conflit de soumission, 503 base indisponible.

## Base (migration `008_exercises.sql`, additive)

`competencies`, `exercises` (le secret `answer` n'est lu que par la correction), `exercise_competencies`,
`exercise_attempts`. Les quiz ajouteront leurs tables en livraison 3.

## Mise en place

```bash
npm run db:migrate
npm run db:seed              # catalogue gi-v1 (si pas déjà fait)
npm run db:seed-subjects     # matière programmation-python
npm run db:seed-exercises    # 53 compétences Python + 9 exercices (8 publiés, 1 brouillon de type code)
```

## Événement pour les modules suivants

`learningEvents.onAttemptRecorded(…)` (`server/src/learning/events.ts`) : émis après chaque tentative enregistrée.
Recommandation, gamification, clustering, risque et agents s'y abonneront. Un abonné en erreur n'affecte jamais
la réponse à l'étudiant.

## Tests

- `server/src/learning/grading.unit.test.ts` (17) : correction par type, normalisation, ordre des choix.
- `server/src/kt/selfReport.unit.test.ts` (11) : usurpation `acct-`, politique `demo`/`all` sur les quatre routes.
- `server/src/routes/exercises.integration.test.ts` (11, Postgres réel) : visibilité, absence de solution,
  première réponse seule au KT, idempotence, concurrence, KT indisponible, matière sans KT, lecture « corrigées seules ».
- `client/src/learning/text.test.ts` : textes (maîtrise jamais confondue avec un taux de réussite).
- Parcours réel avec le service simpleKT : voir le compte rendu de livraison.

## Limites

- 9 exercices pour 53 compétences ; toutes les bonnes réponses des 3 QCM étaient en première position dans les
  fichiers : le mélange par étudiant les déplace, mais il faudrait varier le contenu.
- L'exercice `code` importé par `db:seed-exercises` reste en brouillon : l'enseignant le publie depuis la banque.

## Banque d'exercices de l'enseignant (livraison 2, `/prof/exercices`)

- Enseignant inscrit à la matière (ou administrateur) : compétences de la matière, exercices des quatre types,
  aperçu « vu par l'étudiant », brouillon → publié → archivé, statistiques (réussite, erreurs fréquentes).
- Après des tentatives, une modification incrémente la version ; le type ne peut plus changer (409 `TYPE_LOCKED`).
- Routes : `server/src/routes/teacherExercises.ts` ; validation : `server/src/learning/authoring.ts`.

## Quiz (livraison 3, migration `009_assessments.sql`)

- L'enseignant compose un quiz à partir de la banque (points par question, ouverture/clôture facultatives,
  1 à 10 tentatives, corrections montrées ou non), le publie puis le clôt. Une question en brouillon dans la banque
  peut servir dans un quiz sans être visible en entraînement.
- L'étudiant ne reçoit ni solution ni indice avant sa copie. La copie entière est corrigée par le serveur et
  enregistrée **en une transaction** (`server/src/assessment/service.ts`) : soumission + une tentative par question
  répondue, avec le même service que les exercices (`recordAttemptInTx`). La règle « première réponse seule au KT »
  vaut donc **entre exercices et quiz** : une question déjà faite en entraînement ne recompte pas.
- Idempotence : `submission_id` unique par copie (double clic → même résultat) ; verrou par (étudiant, quiz) pour le
  nombre de tentatives ; 409 `QUIZ_CLOSED`, `NO_ATTEMPTS_LEFT`, `ITEMS_LOCKED` (questions figées après une copie).
- Résultats enseignant : étudiants inscrits (même sans copie), meilleure et dernière note, réussite par question
  avec erreurs fréquentes, réussite par compétence (statistiques observées, pas une maîtrise estimée).
- Tests : `server/src/routes/assessments.integration.test.ts` (6, Postgres réel), `client/src/learning/quizApi.test.ts`.

## Exercices de programmation (livraison 4, prototype)

L'étudiant écrit une fonction Python ; le serveur l'exécute contre des tests cachés et la note est **juste
seulement si tous les tests passent** (score = part des tests réussis). Le premier test échoué est montré
(appel, attendu, obtenu) ; les autres restent cachés.

Exécution (`server/src/learning/codeRunner.ts`, `server/runner/py-runner.mjs`) :

- Python 3 dans **Pyodide** (WebAssembly, paquet npm `pyodide`, licence MPL-2.0, aucun service payant).
- **Un processus Node neuf par soumission** (un autre est préchargé pour répondre vite) : rien ne passe d'un
  étudiant à l'autre.
- Processus lancé avec le **modèle de permissions de Node** (`--permission`) : lecture seule des fichiers de Pyodide
  et du script, aucune écriture, aucun sous-processus, aucun worker, aucun module natif ; **environnement vide**
  (aucune variable du serveur : clés, `DATABASE_URL`) ; mémoire JavaScript limitée (256 Mo).
- Côté Python : système de fichiers en mémoire ; pont vers JavaScript (`js`, `pyodide`) retiré et réimport bloqué.
- **Délai** (`CODE_RUNNER_TIMEOUT_MS`, 4 s par défaut) : au-delà, le processus est tué (boucle infinie → « temps dépassé »).
- Au plus 3 exécutions simultanées ; une panne de l'exécuteur renvoie 503 `RUNNER_UNAVAILABLE` **sans rien
  enregistrer** (ce n'est pas une erreur de l'étudiant). Un renvoi du même `submission_id` ne réexécute pas le code.
- `CODE_RUNNER=off` désactive la correction : les exercices `code` ne peuvent alors pas être publiés.

Tests : `server/src/learning/codeRunner.integration.test.ts` (7 : correction, délai, tentatives d'accès au pont
JavaScript, aux fichiers, à l'environnement, aux sous-processus, au réseau, isolement entre soumissions) et
`server/src/routes/exercisesCode.integration.test.ts` (4, Postgres réel + Pyodide réel).

Limites connues, à dire honnêtement :

- C'est un **prototype** : pas de conteneur ni de seccomp. Node 22 ne permet pas d'interdire le réseau au niveau du
  processus ; le réseau est seulement retiré des objets JavaScript accessibles et le pont Python→JS est coupé.
  Pour une mise en production ouverte, exécuter ce processus dans un conteneur sans réseau.
- Démarrage d'un interpréteur : 1 à 2 s (masqué par le processus préchargé) ; ~14 Mo de dépendance.
- Seules des fonctions sont testées (pas les programmes qui lisent `input()`), avec des valeurs JSON
  (nombres, chaînes, listes, dictionnaires, `None`, booléens ; un tuple est comparé comme une liste).

## Recommandations (REC.1, `server/src/learning/recommend.ts`)

Sur `/exercices`, l'étudiant voit jusqu'à 3 exercices conseillés, renvoyés par `GET /api/exercises`
(`recommendations`). Règle **déterministe et explicable** (pas de modèle appris) : besoin = 1 − maîtrise
simpleKT (ou 1 − réussite observée, ou 0,5 sans donnée) ; adéquation = proximité entre la difficulté de
l'exercice et la difficulté visée par le niveau (< 40 % → 1, < 70 % → 2, sinon 3) ; +0,1 si jamais tenté ;
exercices déjà réussis exclus. Chaque conseil affiche sa raison (« Maîtrise estimée par simpleKT de … : 35 % ;
difficulté 1 adaptée à ce niveau »). Tests : `server/src/learning/recommend.unit.test.ts` (3).
