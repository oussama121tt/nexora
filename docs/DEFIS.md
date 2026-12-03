# Défis et gamification (DEFI.1)

Un **défi** est un problème de programmation Python : on écrit une fonction, qui est corrigée par des tests cachés.
- L'IA **propose** des défis pour une compétence et un niveau.
- L'enseignant **relit et publie** ceux qu'il retient.
- L'étudiant qui réussit un défi gagne des **points (XP)** et des **badges**, et apparaît dans le **classement** de la matière.
- Il peut ensuite **discuter de sa solution avec la tutrice**.

## Ce qui est garanti, et ce qui ne l'est pas

| | Statut |
|---|---|
| La solution écrite par l'IA réussit tous ses tests (exécutée dans l'exécuteur isolé des étudiants, à la génération puis à la publication) | vérifié automatiquement |
| Une fonction vide échoue à au moins un test | vérifié automatiquement |
| Forme : 3 à 8 tests, arguments conformes aux paramètres, au moins 2 sorties différentes, pas d'`import`, pas de `print`/`input` | vérifié automatiquement |
| Pertinence pour la compétence et le niveau, clarté de l'énoncé | **non vérifié** : jugé par l'enseignant, qui seul publie |
| Rien n'est visible des étudiants avant publication | vérifié (tests d'intégration) |
| Les points d'un défi sont donnés une seule fois par étudiant | vérifié (clé primaire + tests) |
| Sans vrai LLM (`LLM_PROVIDER=mock`), aucun défi n'est généré ni simulé | vérifié (503 avec la raison) |

## Côté enseignant : `/prof/defis`

1. Choisir la matière, la compétence, le niveau (1 débutant, 2 intermédiaire, 3 avancé) et le nombre (1 à 3).
2. La génération tourne en arrière-plan, une demande à la fois.
   - Sur un PC sans carte graphique, comptez plusieurs minutes par proposition.
   - Chaque proposition a jusqu'à 3 essais. Une proposition qui échoue à la vérification est refusée, et la raison est affichée (par ex. « la solution échoue au test 4 »).
3. Les propositions vérifiées arrivent avec le statut « Proposé par l'IA — à relire ».
   - L'enseignant voit l'énoncé, le code de départ, les tests cachés, la solution de référence, le modèle utilisé et le résultat de la vérification.
   - Il peut modifier le titre, l'énoncé, les points, les indices et l'explication.
   - Il peut ensuite **publier** ou **refuser**.
4. Un défi publié est figé. Pour le retirer, on l'**archive** : les points déjà gagnés restent.

L'état des demandes de génération est gardé en mémoire et se perd au redémarrage du serveur. Les propositions déjà enregistrées restent.

## Côté étudiant : `/defis`

- Il voit les défis publiés de ses matières, ses points, ses badges (obtenus et à obtenir, avec leur règle) et le classement de chaque matière.
- **Résoudre un défi** : éditeur de code, indices progressifs, correction par le serveur. Aucun point n'est donné pour une réponse fausse.
- **Première réussite** : les points du défi sont gagnés, ainsi que les nouveaux badges. La solution de référence et l'explication s'affichent ensuite.
- **Réussites suivantes** : aucun point supplémentaire. Le message le dit.
- **La première réponse** à un défi alimente simpleKT, avec la source `challenge`, comme pour un exercice. Les suivantes ne comptent pas.
- **« Demander de l'aide à la tutrice »** (avant la réussite) ou **« Discuter de ma solution »** (après) ouvre `/?defi=<id>`.
  - Le serveur charge lui-même l'énoncé et le dernier code de l'étudiant.
  - Avant la réussite, la tutrice a pour consigne de guider sans donner la solution, et la solution de référence ne lui est pas fournie.
  - Après la réussite, elle reçoit la solution de référence pour comparer.

## Règles de gamification (fixes, `server/src/challenges/rewards.ts`)

- **Points par défaut** : niveau 1 = 50 XP, niveau 2 = 100 XP, niveau 3 = 200 XP. L'enseignant peut les modifier avant publication.
- **Badges** : Premier défi ; Du premier coup (réussi à la 1re tentative) ; Cinq défis ; Dix défis ; Niveau avancé (un défi de niveau 3) ; Polyvalent (défis réussis dans 3 compétences).
- **Classement** :
  - par matière, entre les étudiants inscrits qui ont au moins une réussite ;
  - à égalité de points, même rang ;
  - nom affiché : prénom et initiale (jamais l'adresse électronique) ;
  - visible seulement des inscrits à la matière.
- **Points dérivés des tentatives enregistrées** : une coupure après la correction est rattrapée à la lecture suivante, sans doublon.

## Configuration (`server/.env`)

```
LLM_PROVIDER=openai-compatible        # Ollama
CHALLENGE_LLM_MODEL=qwen2.5:7b        # facultatif ; vide = OPENAI_MODEL
CHALLENGE_LLM_TIMEOUT_MS=600000       # délai par appel au LLM (défaut 10 min)
```

La génération demande une sortie JSON au serveur compatible OpenAI (`response_format: json_object`), avec une température de 0.4.

## Base de données (migration `012_challenges.sql`, additive)

- `exercises.is_challenge` : l'exercice d'un défi n'apparaît ni dans la banque, ni dans `/exercices`, ni dans les quiz.
- `challenges` : défi, statut (`proposed`, `published`, `rejected`, `archived`), solution de référence (secrète), traçabilité (modèle, version du prompt, essais, durée) et résultat de la vérification.
- `challenge_solves` : une réussite par étudiant et par défi, avec les points.
- `student_badges` : un badge au plus une fois par étudiant.

## API

| Route | Rôle |
|---|---|
| `GET /api/challenges` | défis publiés, points et badges |
| `GET /api/challenges/:id` | défi ; solution de référence seulement après réussite |
| `POST /api/challenges/:id/attempts` | correction, points, badges |
| `GET /api/challenges/leaderboard?subject=` | classement d'une matière |
| `GET /api/teacher/challenges/config` | génération disponible ? |
| `GET /api/teacher/challenges?subject=` | propositions et défis |
| `GET/PATCH /api/teacher/challenges/:id` | relecture, modification |
| `POST /api/teacher/challenges/generate` | demande de propositions (202) |
| `GET /api/teacher/challenges/jobs?subject=` | avancement |
| `POST /api/teacher/challenges/:id/publish` \| `/reject` \| `/archive` | décision de l'enseignant |

## Tests

| Commande | Portée |
|---|---|
| `cd server && npx vitest run src/challenges` | règles de points et badges, vérification des propositions (exécuteur factice), consignes de la tutrice |
| `cd server && npx vitest run src/routes/challenges.integration.test.ts` | Postgres réel et Pyodide réel, LLM factice : proposition fausse refusée, invisibilité avant publication, accès par matière, points une seule fois, badges, classement, rattrapage, contexte de la tutrice, refus sans LLM |
| `cd client && npx vitest run src/challenges src/llm/ChatClient.challenge.test.ts` | textes, paramètre `?defi=`, envoi de l'identifiant du défi |

**Pas encore testé** :
- génération avec un vrai LLM : à faire sur le PC avec Ollama, en notant le taux de propositions acceptées ;
- route `/api/chat` avec `challenge_id` de bout en bout (le contexte et les consignes sont testés séparément) ;
- spec e2e Playwright des pages.
