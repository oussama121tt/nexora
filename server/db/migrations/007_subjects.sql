-- PH2.2 — matières, niveaux d'étude et inscriptions pédagogiques. Migration ADDITIVE : trois tables nouvelles,
-- aucune table ni colonne existante modifiée ou supprimée, aucune donnée existante touchée.
-- Le rôle d'une inscription (étudiant ou enseignant) est celui du compte ("user".role) : il n'est pas recopié ici,
-- pour qu'un changement de rôle par l'administrateur s'applique partout. Voir docs/MATIERES.md.

create table academic_levels (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[A-Za-z0-9_-]{1,32}$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create table subjects (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[a-z0-9][a-z0-9-]{0,63}$'),
  name text not null check (length(btrim(name)) between 1 and 160),
  -- Un niveau utilisé par une matière ne peut pas être supprimé (restrict) : on renomme ou on réaffecte d'abord.
  level_id uuid references academic_levels (id) on delete restrict,
  description text check (description is null or length(description) <= 2000),
  -- Cours du catalogue Knowledge Tracing suivi pour cette matière (skills.course_slug), null = pas de suivi KT.
  kt_course_slug text check (kt_course_slug is null or length(kt_course_slug) between 1 and 64),
  -- Archivage plutôt que suppression : les inscriptions et l'historique restent consultables par l'administrateur.
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index subjects_level_idx on subjects (level_id);

create table enrollments (
  user_id text not null references "user" (id) on delete cascade,
  subject_id uuid not null references subjects (id) on delete cascade,
  created_by text references "user" (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (user_id, subject_id)
);

-- Recherche des inscrits d'une matière (la clé primaire couvre déjà la recherche par compte).
create index enrollments_subject_idx on enrollments (subject_id);
