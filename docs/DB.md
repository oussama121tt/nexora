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
| `DATABASE_URL` | Connexion de l'application, avec pooling. Absente = pas de base. |
| `DATABASE_URL_DIRECT` | Connexion sans pooling, pour les migrations et le seed (à défaut : `DATABASE_URL`). |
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
npm run db:test      # tests d'intégration Postgres (ignorés sans DATABASE_URL)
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
  donc pas la base). **Après un redémarrage**, ce profil n'existe plus tant que
  l'étudiant n'a pas rappelé `/api/kt/profile` ou `/api/kt/answer`.
- Pour un exemple, la question est liée à `questions` seulement si son identifiant existe.
- Une réponse KT déjà enregistrée reste en base même si le service KT échoue juste après (503).

## Branches Neon

- `dev` : développement et tests.
- `production` : démonstration.

## Limites (v1)

- Pas d'authentification : le pseudonyme n'est pas vérifié (traité par AUTH.1).
- La connexion par pooling n'est testée que si `DATABASE_URL` répond depuis la machine de test.
