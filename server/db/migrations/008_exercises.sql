-- EX.1 — exercices, compétences par matière et tentatives des étudiants. Migration ADDITIVE : quatre tables
-- nouvelles, aucune table ni colonne existante modifiée. Les quiz (livraison 3) ajouteront leurs propres tables.
-- Voir docs/EXERCICES.md.

-- Compétences d'une matière. kt_skill_id relie la compétence au modèle simpleKT (identifiant du catalogue actif,
-- skills.model_id) ; null = matière ou compétence sans suivi KT (statistiques de réussite seulement).
create table competencies (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references subjects (id) on delete cascade,
  code text not null check (code ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  name text not null check (length(btrim(name)) between 1 and 160),
  description text check (description is null or length(description) <= 2000),
  group_name text check (group_name is null or length(group_name) <= 160),
  kt_skill_id text check (kt_skill_id is null or length(kt_skill_id) between 1 and 64),
  sort_order int not null default 0,
  archived_at timestamptz,
  created_by text references "user" (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subject_id, code)
);

create table exercises (
  id uuid primary key default gen_random_uuid(),
  -- Une matière qui a des exercices ne se supprime pas (on l'archive).
  subject_id uuid not null references subjects (id) on delete restrict,
  code text unique not null check (length(code) between 1 and 96),
  type text not null check (type in ('qcm', 'sortie', 'completer', 'code')),
  difficulty smallint not null check (difficulty between 1 and 3),
  statement text not null check (length(btrim(statement)) between 1 and 4000),
  -- Ce que l'étudiant voit : { code?, choices? }.
  content jsonb not null default '{}'::jsonb check (jsonb_typeof(content) = 'object'),
  -- SECRET : jamais renvoyé à un étudiant avant la correction ({ correct_index } | { accepted[] } | { function, tests[] }).
  answer jsonb not null check (jsonb_typeof(answer) = 'object'),
  hints jsonb not null default '[]'::jsonb check (jsonb_typeof(hints) = 'array'),
  explanation text not null check (length(btrim(explanation)) between 1 and 4000),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  origin text not null check (origin in ('content', 'teacher', 'ai')),
  -- Une modification de fond incrémente la version ; chaque tentative garde la version corrigée.
  version int not null default 1 check (version >= 1),
  author_id text references "user" (id) on delete set null,
  author_name text check (author_name is null or length(author_name) <= 160),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);

create index exercises_subject_status_idx on exercises (subject_id, status);

-- 1 ou 2 compétences par exercice (contrôlé par l'application), de la même matière que l'exercice.
create table exercise_competencies (
  exercise_id uuid not null references exercises (id) on delete cascade,
  competency_id uuid not null references competencies (id) on delete restrict,
  primary key (exercise_id, competency_id)
);

create index exercise_competencies_competency_idx on exercise_competencies (competency_id);

-- Une ligne par soumission corrigée par le serveur.
create table exercise_attempts (
  id uuid primary key default gen_random_uuid(),
  -- Identifiant envoyé par le client : un double clic ou un nouvel essai réseau ne crée rien deux fois.
  submission_id uuid unique not null,
  exercise_id uuid not null references exercises (id) on delete restrict,
  exercise_version int not null check (exercise_version >= 1),
  student_id uuid not null references students (id) on delete cascade,
  answer jsonb not null,
  correct boolean not null,
  score numeric(5, 4) not null check (score between 0 and 1),
  hints_used int not null default 0 check (hints_used between 0 and 100),
  duration_ms int check (duration_ms is null or duration_ms between 0 and 86400000),
  attempt_no int not null check (attempt_no >= 1),
  -- Règle validée : seule la PREMIÈRE réponse évaluée d'un étudiant à un exercice alimente simpleKT.
  counted_for_kt boolean not null default false,
  -- Interaction lue par simpleKT (null si non comptée ou si l'exercice n'a pas de compétence reliée au modèle).
  interaction_id bigint unique references interactions (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (student_id, exercise_id, attempt_no),
  check (not counted_for_kt or attempt_no = 1)
);

-- Garantie en base : au plus une tentative comptée pour le KT par étudiant et par exercice.
create unique index exercise_attempts_one_kt_idx on exercise_attempts (student_id, exercise_id) where counted_for_kt;
create index exercise_attempts_student_idx on exercise_attempts (student_id, created_at);
create index exercise_attempts_exercise_idx on exercise_attempts (exercise_id);
