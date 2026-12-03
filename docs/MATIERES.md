# Matières, niveaux d'étude et inscriptions (phase 2, étape 1)

Statut : **implémenté et testé** (tests unitaires, tests d'intégration sur PostgreSQL réel, vérification des pages).

Un enseignant ne voit que les étudiants inscrits à ses matières. L'administrateur gère les niveaux, les matières
et les inscriptions depuis `/admin`. Rien n'a été supprimé : la migration 007 ajoute trois tables.

## Modèle de données (migration `007_subjects.sql`)

| Table | Contenu | Règles |
|---|---|---|
| `academic_levels` | `code` (unique, ex. `S1`), `name`, `sort_order` | Suppression refusée si une matière l'utilise |
| `subjects` | `code` (unique, minuscules et tirets), `name`, `level_id`, `description`, `kt_course_slug`, `archived_at` | Archivage au lieu de suppression |
| `enrollments` | `(user_id, subject_id)` clé primaire, `created_by`, `created_at` | Supprimées avec le compte ou la matière |

- Le rôle d'une inscription est celui du compte (`"user".role`) : un compte `teacher` inscrit enseigne la matière,
  un compte `student` la suit. Un administrateur ne s'inscrit pas.
- `kt_course_slug` relie la matière au catalogue du moteur KT (`skills.course_slug`). Aujourd'hui, seul le parcours
  `Python_programming` est analysé par le moteur : une matière n'affiche des lacunes que si elle porte ce cours.
  Les autres matières affichent « Pas de suivi KT », jamais de lacunes inventées.

## Référentiel (`server/db/reference/subjects.json`)

`npm run db:seed-subjects` crée le niveau **S1** et les **11 matières** issues des dossiers de l'archive S1
fournie par l'équipe, plus « Programmation Python » (parcours KT existant, sans niveau). Le seed est idempotent et
ne réécrit jamais une matière existante : un renommage ou un archivage fait dans `/admin` est conservé.
Il ne crée ni inscription ni résultat.

`npm run auth:seed-dev` inscrit en plus `prof@nexora.test` et `etudiant@nexora.test` à « Programmation Python »
(comptes de développement uniquement), pour que la démonstration du tableau professeur reste possible.

## Règles d'accès

| Route | Étudiant | Enseignant | Admin |
|---|:-:|:-:|:-:|
| `GET /api/me/subjects` | ses matières | ses matières | `[]` |
| `GET /api/teacher/subjects` | 403 | ses matières actives | toutes les actives |
| `GET /api/teacher/students[?subject=<id>]` | 403 | inscrits à ses matières actives ; matière d'un autre : 404 | tous ; filtre possible |
| `GET /api/teacher/students/:id/profile` | 403 | 404 hors périmètre ; `profile: null` si aucune matière partagée suivie par le KT | tout |
| `/api/admin/levels` (GET, POST, PATCH, DELETE) | 403 | 403 | oui |
| `/api/admin/subjects` (GET `?include_archived=1`, POST, PATCH) | 403 | 403 | oui |
| `/api/admin/subjects/:id/enrollments` (GET, POST `{user_id}`, DELETE `/:userId`) | 403 | 403 | oui |
| `GET /api/admin/kt-courses` | 403 | 403 | oui |

- Hors périmètre, l'enseignant reçoit **404** (et non 403) : il n'apprend pas que l'étudiant ou la matière existe.
- Les étudiants anonymes (mode démo) n'ont pas d'inscription : ils ne sont visibles que de l'administrateur.
- Une matière archivée disparaît des vues enseignant et étudiant et n'accepte plus d'inscription ; elle reste
  visible par l'administrateur (`?include_archived=1`) et peut être réactivée.
- Codes de réponse : 201 création, 200 inscription déjà présente (`created: false`), 400 validation,
  404 introuvable, 409 code en double, niveau utilisé ou matière archivée, 503 base indisponible.

## Changement de comportement (à connaître)

Avant cette étape, **tout** professeur voyait **tous** les étudiants. Après la migration, un professeur sans
inscription voit une liste vide jusqu'à ce que l'administrateur l'inscrive à ses matières. Le test d'intégration
AUTH.1 du tableau professeur et le scénario e2e `kt-parcours.spec.ts` ont été adaptés à cette règle.

## Mise en place

```bash
npm run db:migrate          # applique 007_subjects.sql (additive)
npm run db:seed-subjects    # niveau S1 + 12 matières
DEV_SEED_PASSWORD=<mot de passe> npm run auth:seed-dev   # développement : inscriptions de démonstration
```

Base locale sans SSL pour la démonstration : `DB_SSL=disable` (voir `docs/DB.md`, « Base locale »).

## Tests

- `server/src/routes/subjects.integration.test.ts` (10 tests, Postgres réel) : gardes de rôle, niveaux, matières,
  inscriptions, cloisonnement entre deux enseignants, étudiant inscrit sans activité, matière sans suivi KT,
  vue administrateur, archivage, désinscription.
- `server/src/routes/subjects.unit.test.ts` (37 tests, sans base) : chaque route d'administration refuse
  enseignant (403), étudiant (403) et anonyme (401) avant toute requête SQL ; validité du référentiel.
- `server/src/db/ssl.unit.test.ts` (11 tests) : choix du SSL.
- `client/src/pages/teacherText.test.ts` : textes du tableau professeur, code de matière proposé.

## Limites

- Le moteur KT n'analyse que le parcours Python : relier une autre matière à un autre cours du catalogue
  (par ex. `C_programming` pour « Programmation procédurale ») est enregistré mais pas encore exploité.
- Pas d'import en masse des inscriptions (CSV) : une inscription à la fois depuis `/admin`.
- Pas encore de rattachement des cours et documents aux matières (étapes suivantes : exercices, RAG).

## Choix du niveau par l'étudiant (27/11, migration `019_self_enrollment.sql`)

**Ce que voit l'étudiant.** Sur son tableau de bord, il choisit son **année** (1ère, 2ème ou 3ème année ING) et son **semestre** (S1 ou S2). Il est alors inscrit automatiquement aux matières **actives** de ce niveau, et seulement celles de ce semestre. Il peut changer de niveau quand il veut.

**Les niveaux.**
- Il y en a six. La migration les crée : `ING1-S1` … `ING3-S2`.
- L'ancien niveau `S1` du seed devient la 1ère année, semestre 1. Il est renommé « 1ère année ING — Semestre 1 » seulement s'il porte encore son nom d'origine.
- Un niveau sans année ni semestre reste utilisable par l'administrateur, mais il n'est pas proposé à l'étudiant.

**L'administrateur** place chaque matière dans son niveau, comme avant (champ « Niveau » d'une matière). Les 12 matières actuelles sont en 1ère année S1 : les 11 de l'archive S1, et « Programmation Python », placée là le 27/11 parce qu'elle n'avait pas de niveau.

**Origine des inscriptions.** La colonne `enrollments.origin` prend deux valeurs :
- `admin` : inscription faite par l'administrateur. Toutes les inscriptions qui existaient avant la migration sont `admin`.
- `self` : inscription venue du choix de niveau.

**Changer de niveau** se fait en une transaction, avec un verrou par étudiant :
- les inscriptions `self` qui ne correspondent plus sont retirées ;
- celles du nouveau niveau sont ajoutées ;
- les inscriptions `admin` ne sont **jamais** retirées par l'étudiant ;
- l'historique n'est jamais supprimé (tentatives, copies, points) : seule l'inscription change.

**Quand l'administrateur modifie une matière**, les inscriptions `self` sont remises en accord. C'est le cas s'il crée la matière, change son niveau, l'archive ou la réactive.

**Routes.**

| Route | Usage | Accès |
|---|---|---|
| `GET /api/me/level` | niveau choisi et niveaux proposés, avec leurs matières | étudiant seulement (enseignant et administrateur : 403) |
| `POST /api/me/level` `{ level_id }` | enregistrer ou changer son niveau | étudiant seulement |

Chaque choix est journalisé (`level.choose`, avec les matières ajoutées et retirées) : voir docs/PERMISSIONS.md.

**Tests.**
- `server/src/routes/selfEnroll.integration.test.ts` : 7 tests, Postgres réel.
- `client/src/level/text.test.ts`.
