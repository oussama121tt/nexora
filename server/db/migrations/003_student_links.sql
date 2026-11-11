-- AUTH.1 — lien entre comptes et données d'apprentissage, codes d'invitation professeur.
-- Un étudiant connecté a une ligne students (pseudonyme « acct-<id> ») ; nom et e-mail restent dans "user".
alter table students add column user_id text unique references "user" ("id") on delete set null;

-- Codes professeur : le code en clair n'est jamais stocké (SHA-256 seulement).
create table teacher_invites (
  id uuid primary key default gen_random_uuid(),
  code_hash text unique not null,
  created_by text references "user" ("id") on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  max_uses int not null default 1 check (max_uses >= 1),
  uses int not null default 0 check (uses >= 0),
  revoked_at timestamptz
);
