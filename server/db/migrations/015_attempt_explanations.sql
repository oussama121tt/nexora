-- AGENTS — agent d'évaluation : explications d'une réponse incorrecte, gardées pour ne pas rappeler le LLM.
-- Migration ADDITIVE : une table nouvelle.
create table attempt_explanations (
  attempt_id uuid primary key references exercise_attempts (id) on delete cascade,
  -- ia : rédigée par le LLM et acceptée par la garde ; regles : sans LLM.
  source text not null check (source in ('ia', 'regles')),
  model text,
  text text not null check (length(text) between 1 and 2000),
  created_at timestamptz not null default now()
);
