-- EX.3 — quiz (évaluations notées). Migration ADDITIVE : trois tables nouvelles et une colonne facultative
-- (nullable, sans valeur par défaut) sur exercise_attempts pour relier une tentative à sa copie de quiz.
-- Voir docs/EXERCICES.md, section Quiz.

create table assessments (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references subjects (id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 200),
  instructions text check (instructions is null or length(instructions) <= 4000),
  status text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  opens_at timestamptz,
  closes_at timestamptz,
  max_attempts int not null default 1 check (max_attempts between 1 and 10),
  -- Corrections (bonne réponse, explication) montrées à l'étudiant après sa copie.
  show_solutions boolean not null default true,
  created_by text references "user" (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  check (opens_at is null or closes_at is null or closes_at > opens_at)
);

create index assessments_subject_idx on assessments (subject_id, status);

-- Questions d'un quiz : des exercices de la banque (brouillon ou publiés), dans un ordre, avec un barème.
create table assessment_items (
  assessment_id uuid not null references assessments (id) on delete cascade,
  exercise_id uuid not null references exercises (id) on delete restrict,
  position int not null check (position >= 1),
  points numeric(6, 2) not null default 1 check (points > 0 and points <= 100),
  primary key (assessment_id, exercise_id),
  unique (assessment_id, position)
);

-- Une copie rendue. Les réponses sont des lignes exercise_attempts reliées par assessment_submission_id.
create table assessment_submissions (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid unique not null,
  assessment_id uuid not null references assessments (id) on delete restrict,
  student_id uuid not null references students (id) on delete cascade,
  attempt_no int not null check (attempt_no >= 1),
  score numeric(8, 2) not null check (score >= 0),
  max_score numeric(8, 2) not null check (max_score > 0),
  correct_count int not null check (correct_count >= 0),
  item_count int not null check (item_count >= 1),
  duration_ms int check (duration_ms is null or duration_ms between 0 and 86400000),
  submitted_at timestamptz not null default now(),
  unique (assessment_id, student_id, attempt_no)
);

create index assessment_submissions_student_idx on assessment_submissions (student_id, submitted_at);

alter table exercise_attempts add column assessment_submission_id uuid references assessment_submissions (id) on delete set null;
create index exercise_attempts_submission_idx on exercise_attempts (assessment_submission_id);
