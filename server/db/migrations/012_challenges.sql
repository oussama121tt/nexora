-- DEFI.1 — défis (un problème de programmation proposé par l'IA, publié par un enseignant) et gamification
-- (points XP, badges, classement). Migration ADDITIVE : une colonne avec valeur par défaut et des tables nouvelles.
-- Voir docs/DEFIS.md.

-- 1. Un défi s'appuie sur un exercice « code » ordinaire (même correction isolée, mêmes versions, même lien simpleKT),
--    marqué is_challenge : il n'apparaît ni dans la banque d'exercices, ni dans la liste des exercices, ni dans les quiz.
alter table exercises add column is_challenge boolean not null default false;

-- 2. Le défi : proposition de l'IA (status = proposed) tant qu'un enseignant ne l'a pas publiée.
create table challenges (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references subjects (id) on delete restrict,
  competency_id uuid not null references competencies (id) on delete restrict,
  -- Niveau demandé à la génération (1 débutant, 2 intermédiaire, 3 avancé) ; c'est aussi la difficulté de l'exercice.
  level smallint not null check (level between 1 and 3),
  exercise_id uuid unique not null references exercises (id) on delete restrict,
  title text not null check (length(btrim(title)) between 1 and 160),
  -- SECRET : solution de référence, jamais envoyée à un étudiant avant qu'il ait réussi le défi.
  reference_solution text not null check (length(reference_solution) between 1 and 8000),
  xp int not null check (xp between 1 and 1000),
  status text not null default 'proposed' check (status in ('proposed', 'published', 'rejected', 'archived')),
  -- Traçabilité : fournisseur, modèle, version du prompt, durée ; résultat de la vérification par exécution.
  generator jsonb not null check (jsonb_typeof(generator) = 'object'),
  verification jsonb not null check (jsonb_typeof(verification) = 'object'),
  created_by text references "user" (id) on delete set null,
  reviewed_by text references "user" (id) on delete set null,
  reviewed_at timestamptz,
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create index challenges_subject_status_idx on challenges (subject_id, status);
create index challenges_competency_idx on challenges (competency_id);

-- 3. Une réussite par étudiant et par défi : les points ne sont donnés qu'une fois (clé primaire).
--    Dérivée des tentatives enregistrées (exercise_attempts) : la première tentative juste fait foi.
create table challenge_solves (
  challenge_id uuid not null references challenges (id) on delete cascade,
  student_id uuid not null references students (id) on delete cascade,
  attempt_no int not null check (attempt_no >= 1),
  xp int not null check (xp >= 0),
  solved_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (challenge_id, student_id)
);

create index challenge_solves_student_idx on challenge_solves (student_id);

-- 4. Badges obtenus (règles fixes dans le code, server/src/challenges/rewards.ts) : un badge au plus une fois.
create table student_badges (
  student_id uuid not null references students (id) on delete cascade,
  badge text not null check (length(badge) between 1 and 64),
  challenge_id uuid references challenges (id) on delete set null,
  awarded_at timestamptz not null default now(),
  primary key (student_id, badge)
);
