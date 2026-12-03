-- NIVEAU — l'étudiant choisit son niveau (année du cycle ingénieur + semestre) et est inscrit automatiquement aux
-- matières de ce niveau. Migration ADDITIVE : colonnes facultatives et une table nouvelle ; aucune donnée supprimée.
-- Voir docs/MATIERES.md (section « Choix du niveau par l'étudiant »).

-- Année (1 à 3) et semestre d'un niveau. Un niveau sans année ni semestre reste utilisable par l'administrateur,
-- mais n'est pas proposé à l'étudiant.
alter table academic_levels add column if not exists year smallint check (year is null or year between 1 and 3);
alter table academic_levels add column if not exists semester text check (semester is null or semester in ('S1', 'S2'));
create unique index if not exists academic_levels_year_semester_idx on academic_levels (year, semester)
  where year is not null and semester is not null;

-- Origine d'une inscription : « admin » (faite par l'administrateur, jamais retirée par un changement de niveau)
-- ou « self » (venue du choix de niveau de l'étudiant). Les inscriptions existantes sont « admin ».
alter table enrollments add column if not exists origin text not null default 'admin' check (origin in ('admin', 'self'));

-- Niveau choisi par l'étudiant (un seul à la fois).
create table if not exists student_levels (
  user_id text primary key references "user" (id) on delete cascade,
  level_id uuid not null references academic_levels (id) on delete restrict,
  chosen_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists student_levels_level_idx on student_levels (level_id);

-- Le niveau « S1 » du seed (archive S1 de l'équipe) devient 1ère année, semestre 1 ; renommé seulement s'il porte
-- encore son nom d'origine.
update academic_levels set year = 1, semester = 'S1' where code = 'S1' and year is null and semester is null
  and not exists (select 1 from academic_levels where year = 1 and semester = 'S1');
update academic_levels set name = '1ère année ING — Semestre 1' where code = 'S1' and name = 'Semestre 1' and year = 1 and semester = 'S1';

-- Les six niveaux du cycle ingénieur (ceux qui existent déjà ne sont pas recréés).
insert into academic_levels (code, name, sort_order, year, semester)
select v.code, v.name, v.sort_order, v.year, v.semester
from (values
  ('ING1-S1', '1ère année ING — Semestre 1', 11, 1, 'S1'),
  ('ING1-S2', '1ère année ING — Semestre 2', 12, 1, 'S2'),
  ('ING2-S1', '2ème année ING — Semestre 1', 21, 2, 'S1'),
  ('ING2-S2', '2ème année ING — Semestre 2', 22, 2, 'S2'),
  ('ING3-S1', '3ème année ING — Semestre 1', 31, 3, 'S1'),
  ('ING3-S2', '3ème année ING — Semestre 2', 32, 3, 'S2')
) as v(code, name, sort_order, year, semester)
where not exists (select 1 from academic_levels l where l.year = v.year and l.semester = v.semester)
  and not exists (select 1 from academic_levels l where l.code = v.code);
update academic_levels set sort_order = 11 where year = 1 and semester = 'S1' and code = 'S1' and sort_order = 1;

-- « Programmation Python » n'avait pas de niveau : placée en 1ère année S1 (choix du 27/11, modifiable par
-- l'administrateur). Seulement si elle n'a toujours aucun niveau.
update subjects set level_id = (select id from academic_levels where year = 1 and semester = 'S1')
where code = 'programmation-python' and level_id is null;
