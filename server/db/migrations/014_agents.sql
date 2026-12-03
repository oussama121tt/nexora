-- AGENTS — coordination des agents et agent de suivi (docs/AGENTS.md). Migration ADDITIVE : deux tables nouvelles.

-- Journal des traitements : un agent traite un événement (une tentative, ou une vérification périodique) UNE fois.
-- La clé primaire empêche les doublons, même si l'événement est émis deux fois ou traité par deux processus.
create table agent_runs (
  agent text not null check (agent in ('pedagogique', 'evaluation', 'personnalisation', 'suivi')),
  -- submission_id de la tentative, ou « verification:<heure> » pour une vérification périodique.
  event_key text not null check (length(event_key) between 1 and 200),
  status text not null check (status in ('running', 'done', 'error')),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object'),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (agent, event_key)
);

create index agent_runs_recent_idx on agent_runs (agent, created_at desc);

-- Signaux de l'agent de suivi : fondés sur des règles explicites (server/src/agents/suivi.ts), JAMAIS une prédiction.
create table student_alerts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references students (id) on delete cascade,
  subject_id uuid not null references subjects (id) on delete cascade,
  competency_id uuid references competencies (id) on delete cascade,
  rule text not null check (rule in ('echecs-repetes', 'baisse-resultats', 'inactivite')),
  -- Raison lisible, et les faits qui l'ont déclenchée (réponses, dates, taux).
  reason text not null check (length(reason) between 1 and 1000),
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  status text not null default 'open' check (status in ('open', 'seen', 'resolved')),
  resolution text check (resolution is null or length(resolution) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  seen_at timestamptz,
  seen_by text references "user" (id) on delete set null,
  resolved_at timestamptz
);

-- Pas d'alerte répétée : au plus un signal actif (ouvert ou vu) par étudiant, matière, règle et compétence.
create unique index student_alerts_active_idx on student_alerts
  (student_id, subject_id, rule, coalesce(competency_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status <> 'resolved';
create index student_alerts_subject_idx on student_alerts (subject_id, status);
