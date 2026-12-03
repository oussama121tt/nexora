# Base de données (DB.1) — Neon / Postgres

Le serveur conserve les réponses des étudiants et l'historique du Knowledge Tracing (KT) dans
Postgres (Neon). Sans base, l'historique reste en mémoire comme avant.

## Confidentialité

- Un étudiant est identifié par un **pseudonyme** (l'en-tête `x-nexora-session`), jamais par son nom
  ni son e-mail. Ces données n'entrent ni dans `students` ni dans `interactions`.
- Aucune adresse de connexion ni aucune valeur secrète n'est écrite dans les logs, les erreurs,
  les tests ou la documentation. Les erreurs de base sont réduites à un code (`ETIMEDOUT`, etc.).

## Variables (valeurs dans `server/.env`, jamais dans le dépôt)

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Connexion de l'application. Absente = pas de base. Actuellement la connexion directe (sans pooling). |
| `DATABASE_URL_DIRECT` | Connexion sans pooling, pour les migrations et le seed (à défaut : `DATABASE_URL`). |
| `DB_SSL` | `require` (défaut, Neon) ou `disable` (base locale sans SSL). Sans valeur, `?sslmode=disable` dans l'URL a le même effet. |
| `KT_STORE` | `auto` (défaut : postgres si `DATABASE_URL` est définie, sinon memory), `memory` ou `postgres`. `postgres` sans `DATABASE_URL` arrête le serveur au démarrage. |

Les tests e2e forcent `KT_STORE=memory` : ils ne dépendent pas de Neon.

## Schéma et migrations

Fichiers : `server/db/migrations/NNN_nom.sql`, appliqués dans l'ordre, chacun dans sa transaction,
et enregistrés dans la table `schema_migrations`. Relancer la commande ne fait rien si tout est appliqué.

| Table | Contenu |
|---|---|
| `students` | `id` (uuid), `pseudonym` (unique), `created_at` |
| `skills` | 123 compétences du jeu de démonstration (`course = 'demo-assistments'`) |
| `questions` | Questions du jeu de démonstration (`statement` vide : absent des données sources) |
| `question_skills` | Liens question ↔ compétence |
| `interactions` | Une réponse : `submission_id` (unique), `student_id`, `question_id` (nullable = question nouvelle), `skill_ids` (1 à 4), `correct`, `attempts`, `response_time_ms`, `hints`, `source` (`exercice`, `challenge`, `quiz`, `kt-panel`, `example`), `created_at` |

Index : `interactions (student_id, created_at, id)`. La suppression d'un étudiant supprime ses réponses.

## Commandes

Depuis la racine du dépôt (ou depuis `server/`) :

```bash
npm run db:migrate   # applique les migrations (DATABASE_URL_DIRECT)
npm run db:seed      # compétences et questions de démonstration, idempotent
npm run db:test      # tests d'intégration Postgres, sur DATABASE_URL_TEST (ignorés sans aucune base)
```

Le seed lit `ml/nexora-kt-simplekt/model/skills.json` et `questions.json`.

## Routes

- `GET /api/health` : champ `db` = `ok` | `disabled` (pas de `DATABASE_URL`) | `error` (sans détail).
- `POST /api/kt/answer` : enregistre la réponse (source `kt-panel`) puis analyse les 199 dernières
  réponses de l'étudiant (la réponse courante en fait 200).
- `POST /api/kt/load-example` : supprime les réponses démo (`kt-panel`, `example`) puis enregistre
  l'exemple (`example`), dans une seule transaction.
- `POST /api/kt/reset` : supprime uniquement les réponses démo de l'étudiant.
- `POST /api/interactions` : `{submission_id, question_id?, skill_ids, correct, attempts?,
  response_time_ms?, hints?, source}` avec `source` ∈ `exercice`, `challenge`, `quiz`.
  - `201` à la création ; `200` avec la ligne existante si le même `submission_id` revient
    (pas de doublon) ; `409 SUBMISSION_CONFLICT` si ce `submission_id` appartient à un autre étudiant ;
  - `400` si une compétence ou une question est inconnue, ou si le corps est invalide ;
  - `503 {reason: "db"}` si la base est indisponible ou non configurée.
- Base indisponible : les routes KT répondent `503 {reason: "db"}` ; le chat continue sans bloc KT.

## Choix d'implémentation

- Le profil KT calculé est gardé en mémoire par session pour le prompt du tuteur (le chat n'attend
  donc pas la base). **Après un redémarrage**, le chat le recalcule une fois, avant le premier prompt,
  si l'étudiant a un historique en base (même délai KT_TIMEOUT_MS). En cas d'erreur base ou service KT,
  le chat répond sans bloc KT.
- Pour un exemple, la question est liée à `questions` seulement si son identifiant existe.
- Une réponse KT déjà enregistrée reste en base même si le service KT échoue juste après (503).

## Base locale (démonstration hors ligne, PH2.1)

Une base PostgreSQL installée sur le poste de démonstration évite toute dépendance au réseau et à Neon.

1. Installer PostgreSQL 14 ou plus, créer une base : `createdb nexora`.
2. Dans `server/.env` : `DATABASE_URL=postgresql://postgres:<mot de passe>@localhost:5432/nexora`, la même valeur pour `DATABASE_URL_DIRECT`, et `DB_SSL=disable`.
3. `npm run db:migrate`, `npm run db:seed`, `npm run db:seed-subjects`, puis `npm run auth:seed-dev` (mot de passe dans `DEV_SEED_PASSWORD`).

Neon reste le défaut : sans `DB_SSL`, le SSL est obligatoire comme avant (certificat vérifié pour Better Auth).
Un SSL désactivé vers un hôte distant est accepté mais journalisé une fois (avertissement sans adresse).
Une valeur inconnue de `DB_SSL` arrête le serveur avec un message clair.

## Branches Neon

- `dev` : développement et tests.
- `production` : démonstration.

## Pooling (facultatif, à réévaluer au déploiement)

- `DATABASE_URL` pointe actuellement vers la connexion directe : le serveur Fastify est long et n'a pas
  besoin du pooler. Les deux URL répondent depuis la machine de test (vérifié le 11 novembre 2026).
- `prepare: false` est appliqué dans tous les cas : c'est compatible avec le pooler de Neon (mode
  transaction) comme avec la connexion directe. Si l'hôte contient « -pooler », rien d'autre à changer.
- Le pool est limité à 5 connexions, délai de connexion 15 s, SSL requis par défaut (voir « Base locale »).

## Idempotence des réponses

- Le panneau KT envoie un `submission_id` (UUID) par clic ; le nouvel essai automatique réutilise le même.
  Un identifiant déjà enregistré ne crée pas de ligne (`created: false`).
- Le même identifiant pour un autre étudiant renvoie 409, sans révéler les données.

## Limites (v1)

- Pas d'authentification : le pseudonyme n'est pas vérifié (traité par AUTH.1).

## Base de test (e2e et intégration)

- `DATABASE_URL_TEST` (dans `server/.env`, valeur jamais affichée) désigne une base **séparée** de celle de développement.
- Le serveur de test e2e (port 3100) pose `NEXORA_TEST_SERVER=1` : il utilise `DATABASE_URL_TEST` si elle est définie. Sinon il garde `DATABASE_URL` et journalise un avertissement sans valeur (« DATABASE_URL_TEST absente »).
- Migrer la base de test : `npm run db:migrate:test` (même mécanisme que `db:migrate`, sur `DATABASE_URL_TEST`).
- Réveiller la base de test : `npm run db:wake:test` (`DATABASE_URL_TEST` seulement, jamais de repli sur la base de développement).
- Tests d'intégration (SYNC.2) : `src/db/integrationSetup.ts` remplace `DATABASE_URL` et `DATABASE_URL_DIRECT` par
  `DATABASE_URL_TEST` avant tout import. Refus explicite si `DATABASE_URL_TEST` est absente alors qu'une base de
  développement est configurée, ou si elle désigne la même base (comparaison sans affichage). Sans aucune base (CI),
  les tests d'intégration restent ignorés. Le réveil global de Vitest ne touche que la base de test.
- Nettoyage des données de test : `npm run db:cleanup-test` supprime seulement les comptes `test-auth1-*@example.test`, leurs sessions et liens, et les étudiants `test-db1-*` avec leurs réponses. La suite e2e le lance une fois à la fin (`client/e2e/global-teardown.ts`), même après un échec ; les tests d'intégration suppriment aussi leurs données dans `afterAll`.
- Retirer les réponses d'un seul compte sans supprimer le compte : `npm run db:cleanup-test -- --interactions-of <e-mail>`.
- Amorcer la base de test avec les comptes de développement : `npm run auth:seed-dev -- --test`, avec le mot de passe de développement passé en variable d'environnement de la commande (jamais écrit dans un fichier).
