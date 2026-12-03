-- ENTRAÎNEMENT — cours déposés par l'étudiant (privés) et tests d'entraînement générés à partir de ces cours.
-- Migration ADDITIVE : colonnes facultatives, contrainte élargie, tables nouvelles. Aucune donnée existante modifiée.
-- Voir docs/ENTRAINEMENT.md.

-- Document privé d'un étudiant : visible de lui seul (recherche de la tutrice comprise). null = document de la matière.
alter table rag_documents add column if not exists owner_user_id text references "user" (id) on delete cascade;
alter table rag_documents drop constraint if exists rag_documents_origin_check;
alter table rag_documents add constraint rag_documents_origin_check check (origin in ('folder', 'upload', 'student'));
alter table rag_documents add constraint rag_documents_student_owner_check
  check ((origin = 'student') = (owner_user_id is not null)) not valid;
alter table rag_documents validate constraint rag_documents_student_owner_check;
create index if not exists rag_documents_owner_idx on rag_documents (owner_user_id) where owner_user_id is not null;
-- Copie sur les passages : le filtre de confidentialité s'applique dans la recherche même (avant le classement).
alter table rag_chunks add column if not exists owner_user_id text;
create index if not exists rag_chunks_owner_idx on rag_chunks (owner_user_id) where owner_user_id is not null;

-- Test d'entraînement : demandé par l'étudiant, généré par l'IA à partir d'UN de ses documents.
-- Jamais pris en compte par simpleKT ni dans les notes : c'est un entraînement personnel.
create table if not exists practice_tests (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references "user" (id) on delete cascade,
  document_id uuid references rag_documents (id) on delete set null,
  document_title text not null,
  subject_id uuid references subjects (id) on delete set null,
  kind text not null check (kind in ('qcm', 'exercices')),
  question_type text check (question_type in ('qcm', 'completer', 'code')),
  count int not null check (count between 1 and 10),
  difficulty smallint not null check (difficulty between 1 and 3),
  status text not null default 'generating' check (status in ('generating', 'ready', 'failed', 'submitted')),
  error text,
  -- Test précédent dont les erreurs orientent celui-ci (agent de personnalisation).
  previous_test_id uuid references practice_tests (id) on delete set null,
  focus jsonb not null default '[]'::jsonb,
  generation jsonb not null default '{}'::jsonb,
  score int,
  created_at timestamptz not null default now(),
  submitted_at timestamptz
);
create index if not exists practice_tests_user_idx on practice_tests (user_id, created_at desc);

create table if not exists practice_questions (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references practice_tests (id) on delete cascade,
  position int not null check (position >= 1),
  type text not null check (type in ('qcm', 'completer', 'code')),
  statement text not null check (length(statement) between 1 and 4000),
  content jsonb not null default '{}'::jsonb,
  answer jsonb not null,
  explanation text not null default '',
  -- Passage du cours d'où vient la question (référence montrée à l'étudiant).
  source_chunk_id uuid references rag_chunks (id) on delete set null,
  source_ref text,
  source_excerpt text,
  -- Réponse de l'étudiant et correction du serveur (une seule copie par test).
  student_answer jsonb,
  correct boolean,
  feedback jsonb,
  unique (test_id, position)
);

-- Un seul test en préparation par étudiant (deux clics simultanés ne lancent pas deux générations).
create unique index if not exists practice_tests_one_generating_idx on practice_tests (user_id) where status = 'generating';
