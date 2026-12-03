-- VERIF.1 — corrections versionnées et choix de QCM à identifiants stables. Migration ADDITIVE : une table nouvelle,
-- un déclencheur, et des clés ajoutées dans les colonnes JSON existantes (rien n'est supprimé).
--
-- 1. Identifiants stables des choix de QCM : content.choice_ids (parallèle à content.choices) et answer.correct_id.
--    L'étudiant répond par identifiant (jamais par position affichée) ; un identifiant inconnu = exercice modifié
--    depuis l'affichage → refus (409) au lieu d'une correction fausse. Identifiants des exercices existants : dérivés
--    de façon déterministe (exercice, rang d'origine) ; ensuite, ils suivent chaque choix lors des modifications.
update exercises e set
  content = jsonb_set(e.content, '{choice_ids}', (
    select jsonb_agg(substr(md5(e.id::text || ':' || (i - 1)::text), 1, 12) order by i)
    from generate_series(1, jsonb_array_length(e.content->'choices')) as i)),
  answer = jsonb_set(e.answer, '{correct_id}', to_jsonb(substr(md5(e.id::text || ':' || (e.answer->>'correct_index')), 1, 12)))
where e.type = 'qcm' and jsonb_typeof(e.content->'choices') = 'array' and not (e.content ? 'choice_ids');

-- 2. Une ligne par version d'exercice : énoncé, contenu, correction et explication EXACTS de cette version.
--    Les tentatives (exercise_attempts.exercise_version) et les copies de quiz se relisent avec leur version.
create table exercise_versions (
  exercise_id uuid not null references exercises (id) on delete cascade,
  version int not null,
  type text not null,
  statement text not null,
  content jsonb not null,
  answer jsonb not null,
  explanation text not null,
  created_at timestamptz not null default now(),
  primary key (exercise_id, version)
);

insert into exercise_versions (exercise_id, version, type, statement, content, answer, explanation)
select id, version, type, statement, content, answer, explanation from exercises
on conflict do nothing;

-- Toute création ou modification d'exercice met à jour l'instantané de SA version (le serveur incrémente la version
-- dès qu'une tentative existe : une version déjà utilisée par une copie n'est donc jamais réécrite).
create function exercise_versions_snapshot() returns trigger language plpgsql as $$
begin
  insert into exercise_versions (exercise_id, version, type, statement, content, answer, explanation)
  values (new.id, new.version, new.type, new.statement, new.content, new.answer, new.explanation)
  on conflict (exercise_id, version) do update set
    type = excluded.type, statement = excluded.statement, content = excluded.content,
    answer = excluded.answer, explanation = excluded.explanation;
  return new;
end $$;

create trigger exercise_versions_snapshot after insert or update of statement, content, answer, explanation, version, type
on exercises for each row execute function exercise_versions_snapshot();

-- 3. Version de chaque question au moment de la copie (y compris les questions laissées sans réponse) : la copie se
--    relit toujours avec l'énoncé et la correction de CE moment, même si l'exercice est modifié ensuite.
alter table assessment_submissions add column item_versions jsonb;
