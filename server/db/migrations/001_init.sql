-- DB.1 — schéma initial : étudiants, compétences, questions, interactions.
-- Appliqué par `npm run db:migrate` (chaque fichier dans sa transaction, une seule fois).
-- Aucune donnée personnelle : seul un pseudonyme identifie un étudiant (voir docs/DB.md).

create table students (
  id uuid primary key default gen_random_uuid(),
  pseudonym text unique not null,
  created_at timestamptz not null default now()
);

create table skills (
  id text primary key,
  name text not null,
  course text not null,
  created_at timestamptz default now()
);

create table questions (
  id text primary key,
  statement text,
  course text not null,
  created_at timestamptz default now()
);

create table question_skills (
  question_id text not null references questions(id),
  skill_id text not null references skills(id),
  primary key (question_id, skill_id)
);

-- question_id null = question nouvelle (difficulté neutre pour le modèle).
create table interactions (
  id bigint generated always as identity primary key,
  submission_id uuid unique not null,
  student_id uuid not null references students(id) on delete cascade,
  question_id text null references questions(id),
  skill_ids text[] not null check (cardinality(skill_ids) between 1 and 4),
  correct boolean not null,
  attempts int,
  response_time_ms int check (response_time_ms >= 0),
  hints int not null default 0,
  source text not null check (source in ('exercice', 'challenge', 'quiz', 'kt-panel', 'example')),
  created_at timestamptz not null default now()
);

create index interactions_student_created_idx on interactions (student_id, created_at, id);
