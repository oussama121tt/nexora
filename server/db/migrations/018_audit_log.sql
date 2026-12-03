-- DROITS — journal des actions administratives sensibles (rôles, blocages, codes professeur, niveaux, matières,
-- inscriptions). Additif : aucune table existante n'est modifiée. Lecture : GET /api/admin/audit (admin).
create table if not exists audit_log (
  id bigserial primary key,
  actor_id text,
  actor_name text,
  action text not null check (length(action) between 1 and 64),
  target_type text not null check (length(target_type) between 1 and 32),
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_created_idx on audit_log (created_at desc);
create index if not exists audit_log_target_idx on audit_log (target_type, target_id);
