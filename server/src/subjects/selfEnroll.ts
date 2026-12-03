// NIVEAU — choix du niveau par l'étudiant (année du cycle ingénieur + semestre) et inscriptions automatiques.
// Règles (docs/MATIERES.md) :
//   - l'étudiant est inscrit aux matières ACTIVES de son niveau (origine « self ») ;
//   - changer de niveau retire les inscriptions « self » qui ne correspondent plus ; les inscriptions faites par
//     l'administrateur (origine « admin ») ne sont jamais retirées par l'étudiant ;
//   - l'historique (tentatives, copies, points) n'est jamais supprimé : seule l'inscription change ;
//   - quand l'administrateur place une matière dans un niveau (ou l'en retire, l'archive), les étudiants de ce
//     niveau sont inscrits (ou désinscrits) automatiquement.
import type { Exec, Sql } from '../db/pool.js';

export interface LevelOption {
  id: string;
  code: string;
  name: string;
  year: number;
  semester: 'S1' | 'S2';
  subjects: Array<{ id: string; name: string }>;
}

/** Niveaux proposés à l'étudiant : ceux qui ont une année et un semestre, avec leurs matières actives. */
export async function levelOptions(sql: Sql | Exec): Promise<LevelOption[]> {
  const rows = await sql<Array<{ id: string; code: string; name: string; year: number; semester: 'S1' | 'S2'; subjects: Array<{ id: string; name: string }> | null }>>`
    select l.id, l.code, l.name, l.year, l.semester,
           (select json_agg(json_build_object('id', s.id, 'name', s.name) order by s.name)
              from subjects s where s.level_id = l.id and s.archived_at is null) as subjects
    from academic_levels l
    where l.year is not null and l.semester is not null
    order by l.year, l.semester`;
  return rows.map((r) => ({ ...r, subjects: r.subjects ?? [] }));
}

export async function levelOf(sql: Sql | Exec, userId: string): Promise<{ id: string; name: string; year: number; semester: 'S1' | 'S2'; chosenAt: Date } | null> {
  const [row] = await sql<Array<{ id: string; name: string; year: number; semester: 'S1' | 'S2'; chosen_at: Date }>>`
    select l.id, l.name, l.year, l.semester, sl.updated_at as chosen_at
    from student_levels sl join academic_levels l on l.id = sl.level_id
    where sl.user_id = ${userId}`;
  return row ? { id: row.id, name: row.name, year: row.year, semester: row.semester, chosenAt: row.chosen_at } : null;
}

export type ChooseResult =
  | { ok: true; level: { id: string; name: string }; added: string[]; removed: string[]; kept: string[] }
  | { ok: false; reason: 'level_not_found' };

/**
 * Choix (ou changement) du niveau d'un étudiant, en une transaction.
 * added : matières où il vient d'être inscrit ; removed : inscriptions « self » retirées ; kept : inscriptions
 * « admin » d'un autre niveau, conservées.
 */
export async function chooseLevel(sql: Sql, userId: string, levelId: string): Promise<ChooseResult> {
  return sql.begin(async (tx) => {
    const [level] = await tx<{ id: string; name: string }[]>`
      select id, name from academic_levels where id = ${levelId} and year is not null and semester is not null for share`;
    if (!level) return { ok: false, reason: 'level_not_found' } as const;
    // Verrou par étudiant : deux choix simultanés ne se mélangent pas.
    await tx`select pg_advisory_xact_lock(hashtext(${'student-level:' + userId}))`;
    const removed = await tx<{ name: string }[]>`
      delete from enrollments e using subjects s
      where e.user_id = ${userId} and e.origin = 'self' and s.id = e.subject_id
        and (s.level_id is distinct from ${levelId}::uuid or s.archived_at is not null)
      returning s.name`;
    const added = await tx<{ name: string }[]>`
      insert into enrollments (user_id, subject_id, created_by, origin)
      select ${userId}, s.id, ${userId}, 'self' from subjects s
      where s.level_id = ${levelId} and s.archived_at is null
      on conflict (user_id, subject_id) do nothing
      returning (select name from subjects where id = subject_id) as name`;
    const kept = await tx<{ name: string }[]>`
      select s.name from enrollments e join subjects s on s.id = e.subject_id and s.archived_at is null
      where e.user_id = ${userId} and e.origin = 'admin' and s.level_id is distinct from ${levelId}::uuid
      order by s.name`;
    await tx`
      insert into student_levels (user_id, level_id) values (${userId}, ${levelId})
      on conflict (user_id) do update set level_id = excluded.level_id, updated_at = now()`;
    return { ok: true, level, added: added.map((r) => r.name).sort(), removed: removed.map((r) => r.name).sort(), kept: kept.map((r) => r.name) } as const;
  }) as Promise<ChooseResult>;
}

/**
 * Après création ou modification d'une matière par l'administrateur : les étudiants dont le niveau choisi est celui
 * de la matière y sont inscrits ; les inscriptions « self » qui ne correspondent plus sont retirées.
 * Les inscriptions « admin » ne sont jamais touchées.
 */
export async function syncSubjectSelfEnrollments(sql: Sql | Exec, subjectId: string): Promise<{ added: number; removed: number }> {
  const removed = await sql`
    delete from enrollments e using subjects s
    where e.subject_id = ${subjectId} and s.id = e.subject_id and e.origin = 'self'
      and (s.archived_at is not null
           or not exists (select 1 from student_levels sl where sl.user_id = e.user_id and sl.level_id = s.level_id))
    returning e.user_id`;
  const added = await sql`
    insert into enrollments (user_id, subject_id, created_by, origin)
    select sl.user_id, s.id, sl.user_id, 'self'
    from subjects s
    join student_levels sl on sl.level_id = s.level_id
    join "user" u on u.id = sl.user_id and (u.role is null or u.role = 'student')
    where s.id = ${subjectId} and s.archived_at is null
    on conflict (user_id, subject_id) do nothing
    returning user_id`;
  return { added: added.length, removed: removed.length };
}
