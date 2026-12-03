// PH2.2 — accès aux matières, niveaux et inscriptions (Postgres). Aucune règle d'autorisation ici :
// les routes vérifient le rôle avant d'appeler ces fonctions. Voir docs/MATIERES.md.
import type { Exec, Sql } from '../db/pool.js';

export interface LevelRow {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  subjects: number;
}

export interface SubjectRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  kt_course_slug: string | null;
  archived: boolean;
  level_id: string | null;
  level_code: string | null;
  level_name: string | null;
  teachers: number;
  students: number;
}

export interface EnrollmentRow {
  user_id: string;
  name: string;
  email: string;
  role: string | null;
  banned: boolean | null;
  created_at: Date;
}

/** Violation d'une contrainte d'unicité (code de niveau ou de matière déjà pris). */
export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === '23505';
}
/** Violation de clé étrangère (niveau utilisé, niveau inconnu). */
export function isForeignKeyViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === '23503';
}
/**
 * SYNC.2 — suppression bloquée par une clé étrangère « on delete restrict » : Postgres lève 23001
 * (restrict_violation), pas 23503. Les deux signifient « encore référencé ».
 */
export function isRestrictViolation(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === '23001' || code === '23503';
}
/** Violation d'une contrainte CHECK (format de code, longueur). */
export function isCheckViolation(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === '23514';
}

// ---------- Niveaux ----------

export async function listLevels(sql: Sql): Promise<LevelRow[]> {
  return sql<LevelRow[]>`
    select l.id, l.code, l.name, l.sort_order,
           (select count(*)::int from subjects s where s.level_id = l.id) as subjects
    from academic_levels l
    order by l.sort_order, l.name`;
}

export async function createLevel(sql: Exec, v: { code: string; name: string; sort_order: number }): Promise<LevelRow> {
  const [row] = await sql<LevelRow[]>`
    insert into academic_levels (code, name, sort_order) values (${v.code}, ${v.name}, ${v.sort_order})
    returning id, code, name, sort_order, 0::int as subjects`;
  return row;
}

export async function updateLevel(sql: Sql, id: string, v: { name?: string; sort_order?: number }): Promise<LevelRow | null> {
  const [row] = await sql<LevelRow[]>`
    update academic_levels set
      name = coalesce(${v.name ?? null}, name),
      sort_order = coalesce(${v.sort_order ?? null}::int, sort_order)
    where id = ${id}
    returning id, code, name, sort_order,
      (select count(*)::int from subjects s where s.level_id = academic_levels.id) as subjects`;
  return row ?? null;
}

/** Supprime un niveau sans matière. Renvoie 'not_found', 'in_use' ou 'deleted'. */
export async function deleteLevel(sql: Sql, id: string): Promise<'not_found' | 'in_use' | 'deleted'> {
  try {
    const rows = await sql`delete from academic_levels where id = ${id} returning id`;
    return rows.length ? 'deleted' : 'not_found';
  } catch (err) {
    if (isRestrictViolation(err)) return 'in_use';
    throw err;
  }
}

// ---------- Matières ----------

const SUBJECT_COLUMNS = (sql: Sql | Exec) => sql`
  s.id, s.code, s.name, s.description, s.kt_course_slug, (s.archived_at is not null) as archived,
  s.level_id, l.code as level_code, l.name as level_name,
  (select count(*)::int from enrollments e join "user" u on u.id = e.user_id
     where e.subject_id = s.id and u.role = 'teacher') as teachers,
  (select count(*)::int from enrollments e join "user" u on u.id = e.user_id
     where e.subject_id = s.id and (u.role is null or u.role = 'student')) as students`;

export async function listSubjects(sql: Sql, opts: { includeArchived: boolean }): Promise<SubjectRow[]> {
  return sql<SubjectRow[]>`
    select ${SUBJECT_COLUMNS(sql)}
    from subjects s left join academic_levels l on l.id = s.level_id
    where ${opts.includeArchived} or s.archived_at is null
    order by l.sort_order nulls last, s.name`;
}

export async function getSubject(sql: Sql | Exec, id: string): Promise<SubjectRow | null> {
  const [row] = await sql<SubjectRow[]>`
    select ${SUBJECT_COLUMNS(sql)}
    from subjects s left join academic_levels l on l.id = s.level_id
    where s.id = ${id}`;
  return row ?? null;
}

export interface SubjectInput {
  code: string;
  name: string;
  level_id: string | null;
  description: string | null;
  kt_course_slug: string | null;
}

export async function createSubject(sql: Sql, v: SubjectInput): Promise<SubjectRow> {
  const [created] = await sql<{ id: string }[]>`
    insert into subjects (code, name, level_id, description, kt_course_slug)
    values (${v.code}, ${v.name}, ${v.level_id}, ${v.description}, ${v.kt_course_slug})
    returning id`;
  return (await getSubject(sql, created.id))!;
}

export interface SubjectPatch {
  name?: string;
  level_id?: string | null;
  description?: string | null;
  kt_course_slug?: string | null;
  archived?: boolean;
}

/** Mise à jour partielle : seules les clés présentes sont modifiées (null efface une valeur facultative). */
export async function updateSubject(sql: Sql, id: string, p: SubjectPatch): Promise<SubjectRow | null> {
  const has = (k: keyof SubjectPatch) => Object.prototype.hasOwnProperty.call(p, k);
  const rows = await sql`
    update subjects set
      name = case when ${has('name')} then ${p.name ?? null} else name end,
      level_id = case when ${has('level_id')} then ${p.level_id ?? null}::uuid else level_id end,
      description = case when ${has('description')} then ${p.description ?? null} else description end,
      kt_course_slug = case when ${has('kt_course_slug')} then ${p.kt_course_slug ?? null} else kt_course_slug end,
      archived_at = case when ${has('archived')}
                         then (case when ${p.archived ?? false} then coalesce(archived_at, now()) else null end)
                         else archived_at end,
      updated_at = now()
    where id = ${id}
    returning id`;
  if (!rows.length) return null;
  return getSubject(sql, id);
}

/** Cours connus du catalogue KT actif (pour relier une matière au suivi de maîtrise). */
export async function listKtCourses(sql: Sql, catalog: string): Promise<Array<{ slug: string; name: string | null; skills: number }>> {
  return sql<Array<{ slug: string; name: string | null; skills: number }>>`
    select course_slug as slug, max(course_fr) as name, count(*)::int as skills
    from skills
    where catalog_version = ${catalog} and course_slug is not null
    group by course_slug
    order by coalesce(max(course_fr), course_slug)`;
}

export async function ktCourseExists(sql: Sql, catalog: string, slug: string): Promise<boolean> {
  const [row] = await sql`
    select 1 from skills where catalog_version = ${catalog} and course_slug = ${slug} limit 1`;
  return Boolean(row);
}

// ---------- Inscriptions ----------

export async function listEnrollments(sql: Sql, subjectId: string): Promise<EnrollmentRow[]> {
  return sql<EnrollmentRow[]>`
    select u.id as user_id, u.name, u.email, u.role, u.banned, e.created_at
    from enrollments e join "user" u on u.id = e.user_id
    where e.subject_id = ${subjectId}
    order by (u.role = 'teacher') desc, u.name`;
}

export type EnrollResult =
  | { ok: true; created: boolean }
  | { ok: false; reason: 'subject_not_found' | 'subject_archived' | 'user_not_found' | 'admin_not_enrollable' };

/** Inscrit un compte étudiant ou enseignant. Idempotent : une inscription existante renvoie created=false. */
export async function enroll(sql: Sql, subjectId: string, userId: string, actorId: string): Promise<EnrollResult> {
  return sql.begin(async (tx) => {
    const [subject] = await tx<{ archived: boolean }[]>`
      select (archived_at is not null) as archived from subjects where id = ${subjectId} for share`;
    if (!subject) return { ok: false, reason: 'subject_not_found' } as const;
    if (subject.archived) return { ok: false, reason: 'subject_archived' } as const;
    const [user] = await tx<{ role: string | null }[]>`select role from "user" where id = ${userId}`;
    if (!user) return { ok: false, reason: 'user_not_found' } as const;
    if (user.role === 'admin') return { ok: false, reason: 'admin_not_enrollable' } as const;
    const inserted = await tx`
      insert into enrollments (user_id, subject_id, created_by) values (${userId}, ${subjectId}, ${actorId})
      on conflict (user_id, subject_id) do nothing
      returning user_id`;
    return { ok: true, created: inserted.length > 0 } as const;
  }) as Promise<EnrollResult>;
}

export async function unenroll(sql: Sql, subjectId: string, userId: string): Promise<boolean> {
  const rows = await sql`delete from enrollments where subject_id = ${subjectId} and user_id = ${userId} returning user_id`;
  return rows.length > 0;
}

/** Matières actives d'un compte (étudiant ou enseignant), avec le niveau. */
export async function subjectsOfUser(sql: Sql, userId: string): Promise<SubjectRow[]> {
  return sql<SubjectRow[]>`
    select ${SUBJECT_COLUMNS(sql)}
    from enrollments e
    join subjects s on s.id = e.subject_id and s.archived_at is null
    left join academic_levels l on l.id = s.level_id
    where e.user_id = ${userId}
    order by l.sort_order nulls last, s.name`;
}

/** Vue publique d'une matière (réponses d'API). */
export function publicSubject(r: SubjectRow) {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    level: r.level_id ? { id: r.level_id, code: r.level_code, name: r.level_name } : null,
    ktCourse: r.kt_course_slug,
    archived: r.archived,
    teachers: r.teachers,
    students: r.students,
  };
}
