# Comptes et rôles (AUTH.1)

Les élèves, les professeurs et les administrateurs se connectent avec un e-mail et un mot de passe.
Les données d'apprentissage restent pseudonymes : le nom et l'e-mail vivent uniquement dans les tables
d'authentification.

## Rôles et permissions

| Action | Anonyme (démo) | student | teacher | admin |
|---|:-:|:-:|:-:|:-:|
| Tutrice, exercices, `/api/kt/*`, `/api/interactions` | oui (pseudonyme) | oui (son étudiant) | oui | oui |
| `GET /api/me`, `GET /api/me/profile` | non (401) | oui | oui | oui |
| `GET /api/teacher/students`, `GET /api/teacher/students/:id/profile`, `GET /api/teacher/subjects` | non (401) | non (403) | oui, **ses matières seulement** (PH2.3) | oui (tout) |
| `GET /api/me/subjects` | non (401) | oui | oui | oui |
| `/api/admin/levels`, `/api/admin/subjects`, `/api/admin/subjects/:id/enrollments`, `/api/admin/kt-courses` | non (401) | non (403) | non (403) | oui |
| `GET /api/admin/users`, `PATCH /api/admin/users/:id/role`, `POST …/ban`, `POST …/unban` | non (401) | non (403) | non (403) | oui |
| `POST /api/admin/teacher-invites`, `GET /api/admin/teacher-invites`, `POST …/:id/revoke` | non (401) | non (403) | non (403) | oui |
| `POST /api/register` (avec code professeur) | oui | oui | oui | oui |

- Compte bloqué : 401 partout, sans repli sur le mode démo.
- Un administrateur ne peut pas retirer son propre rôle admin, ni se bloquer lui-même.
- Le rôle `admin` ne s'obtient jamais par l'inscription.

## Identité des requêtes (`/api/kt/*`, `/api/interactions`, chat)

1. Utilisateur connecté (non bloqué) : son étudiant. Clé `acct-<identifiant du compte>` ; la ligne
   `students` est liée au compte (`students.user_id`) dès la première requête.
2. Sinon, si `ALLOW_ANONYMOUS_DEMO` est vrai (défaut : vrai hors `production`) : pseudonyme
   `x-nexora-session`, comme avant. En-tête absent ou invalide : 400.
3. Sinon : 401.

Le chat sans connexion répond comme avant en mode démo, sans bloc KT. En production sans connexion : 401.

## Créer le compte administrateur

Commande à lancer par la personne responsable, dans un terminal :

```bash
npm run auth:create-admin
```

Elle demande l'e-mail, le nom et le mot de passe (masqué, saisi deux fois). Elle crée le compte, ou
promeut un compte existant (son mot de passe reste inchangé). Le mot de passe n'est jamais passé en
argument ni affiché. Sans terminal interactif, la commande refuse de s'exécuter.

## Codes professeur

- Créés par un administrateur (Administration, ou `POST /api/admin/teacher-invites` avec
  `expires_in_days` (1 à 365) et `max_uses` (1 à 100)). Le code en clair n'est affiché **qu'une seule fois**.
- Stockés hachés (SHA-256) dans `teacher_invites`. La liste des codes ne renvoie jamais le code ni son empreinte.
- Un code est refusé s'il est expiré, révoqué ou épuisé (`uses >= max_uses`), avec le motif affiché.
- Un code valide donne le rôle `teacher` à l'inscription et incrémente `uses`. Une inscription échouée
  rend l'utilisation (compensation) et ne laisse aucun compte à moitié créé.
- La réservation du code est atomique (un seul `UPDATE` conditionnel) : sous concurrence, un code à usage
  unique n'est consommé qu'une fois (testé).

## Mode démo

Hors production, l'application fonctionne sans compte, comme avant : bouton « Se connecter » en haut à
droite, sans effet sur la scène 3D, la voix ou le chat. En production, `ALLOW_ANONYMOUS_DEMO=1` permet
de le garder explicitement (la suite e2e le force).

## Comptes de développement (`npm run auth:seed-dev`)

Trois comptes de **développement uniquement** : `admin@nexora.test`, `prof@nexora.test`,
`etudiant@nexora.test`. Le mot de passe est lu dans la variable `DEV_SEED_PASSWORD` au moment du
lancement, jamais dans un fichier. La commande refuse de s'exécuter si `NODE_ENV=production`.

- Ne pas lancer sur la branche « production ».
- Avant toute démo publique : créer un vrai administrateur avec `npm run auth:create-admin`, avec un
  mot de passe fort, et supprimer ces comptes de développement.

## Variables (noms seulement, valeurs dans `server/.env`)

| Variable | Rôle |
|---|---|
| `BETTER_AUTH_SECRET` | Secret de session (obligatoire pour la connexion). Jamais journalisé. |
| `BETTER_AUTH_URL` | URL publique de l'API (facultative). |
| `ALLOW_ANONYMOUS_DEMO` | `1` ou `0` pour forcer la démo sans compte ; sinon vrai hors production. |
| `DATABASE_URL` / `DATABASE_URL_DIRECT` | Base Postgres (voir `docs/DB.md`). |
| `DEV_SEED_PASSWORD` | Uniquement pour `auth:seed-dev`, au lancement de la commande. |
| `AUTH_RATE_LIMIT_MAX` | Tests e2e uniquement. Relève la limite de connexion et d'inscription (par défaut : 3 tentatives par 10 s, règles de Better Auth). **Ignorée en production** (un avertissement sans valeur est journalisé). Ne pas la mettre dans un `.env` partagé. |

## Limite de connexion

Par défaut : Better Auth applique 3 tentatives par 10 secondes sur connexion et inscription, et 10 par minute sur le reste. La variable `AUTH_RATE_LIMIT_MAX` ne sert qu'à la suite e2e (serveur de test, valeur 1000) et n'a aucun effet en production.

## Sécurité des sessions

- Cookie de session `httpOnly`, `SameSite=Lax`, `secure` en production.
- Origines de confiance : `http://localhost:5173` et `http://localhost:5175`.
- Mot de passe : 8 caractères minimum (et 128 maximum).
- Limitation des tentatives de connexion : 10 par minute et par adresse (mémoire du processus).
- Bloquer un compte supprime ses sessions ouvertes.

## Routes de compte

| Route | Rôle |
|---|---|
| `/api/auth/*` | Better Auth (connexion, déconnexion, session) |
| `POST /api/register` | Inscription (`name`, `email`, `password`, `teacherCode` facultatif) |
| `GET /api/me` | Compte connecté (rôle, nom, e-mail) |
| `GET /api/me/profile` | Son profil de maîtrise (lecture seule) |
| `GET /api/teacher/students` | Liste : nom affiché, nombre de réponses, 3 lacunes principales, dernière activité |
| `GET /api/teacher/students/:id/profile` | Profil d'un étudiant (lecture seule) |
| `GET /api/admin/users` | Comptes |
| `PATCH /api/admin/users/:id/role` | Changer le rôle (`student`, `teacher`, `admin`) |
| `POST /api/admin/users/:id/ban` · `…/unban` | Bloquer, débloquer |
| `POST /api/admin/teacher-invites` | Créer un code (code affiché une fois) |
| `GET /api/admin/teacher-invites` | Liste des codes (sans code ni empreinte) |
| `POST /api/admin/teacher-invites/:id/revoke` | Révoquer un code |

Une base indisponible répond `503 {reason: "db"}` sur ces routes ; le service KT indisponible répond
`503 {reason: "KT_UNAVAILABLE"}` sur les profils.

## Confidentialité

- `students` et `interactions` ne contiennent que le pseudonyme (`acct-<identifiant>` pour un compte).
- Le nom et l'e-mail restent dans la table `"user"`, visibles seulement des professeurs (nom affiché)
  et des administrateurs (comptes).
- Aucune adresse de connexion, mot de passe, secret ni jeton dans les logs, les erreurs, les tests ou
  les commits.

## Limites de la v1

- Pas de vérification d'e-mail.
- Pas de réinitialisation du mot de passe par e-mail (un administrateur peut bloquer un compte).
- Limitation des tentatives en mémoire : elle ne se partage pas entre plusieurs processus.
- Vue administrateur du tableau de bord : seuls les étudiants qui ont une activité (une ligne `students`). Vue enseignant : tous les inscrits de ses matières, même sans activité (PH2.3, voir `docs/MATIERES.md`).
- La création d'un compte avec code professeur n'est pas une seule transaction SQL : Better Auth gère
  ses propres connexions. L'atomicité repose sur la réservation du code et sur une compensation en cas
  d'échec.
- Les tests d'intégration utilisent la base « dev » ; leurs comptes `test-auth1-` sont supprimés.
