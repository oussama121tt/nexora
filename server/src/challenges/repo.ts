// DEFI.1 — accès aux défis, réussites, points et badges (Postgres). Règles d'accès en SQL, comme learning/repo.ts :
// un étudiant ne voit que les défis PUBLIÉS des matières actives où il est inscrit.
// La solution de référence (reference_solution) ne sort d'ici vers un étudiant qu'après sa réussite.
import type { Exec, Sql } from '../db/pool.js';
import type { Viewer } from '../learning/repo.js';
import { newExerciseCode } from '../learning/authoring.js';
import { BADGES, displayName, newBadges, rankRows, type SolveFact } from './rewards.js';
import type { VerifiedProposal } from './generate.js';

export interface ChallengeRow {
  id: string; subject_id: string; subject_name: string; competency_id: string; competency_name: string;
  competency_group: string | null; level: number; exercise_id: string; title: string; xp: number; status: string;
  published_at: Date | null; created_at: Date;
}

const COLS = (sql: Sql | Exec) => sql`
  c.id, c.subject_id, s.name as subject_name, c.competency_id, k.name as competency_name, k.group_name as competency_group,
  c.level, c.exercise_id, c.title, c.xp, c.status, c.published_at, c.created_at`;

const visibleTo = (sql: Sql | Exec, v: Viewer) => sql`
  c.status = 'published' and s.archived_at is null
  and (${v.role === 'admin'} or exists (
    select 1 from enrollments en where en.subject_id = c.subject_id and en.user_id = ${v.userId}))`;

export async function listPublished(sql: Sql, v: Viewer, subjectId?: string): Promise<ChallengeRow[]> {
  return sql<ChallengeRow[]>`
    select ${COLS(sql)}
    from challenges c join subjects s on s.id = c.subject_id join competencies k on k.id = c.competency_id
    where ${visibleTo(sql, v)} and (${subjectId ?? null}::uuid is null or c.subject_id = ${subjectId ?? null}::uuid)
    order by s.name, k.sort_order, c.level, c.published_at desc
    limit 500`;
}

export async function getPublished(sql: Sql | Exec, v: Viewer, id: string): Promise<(ChallengeRow & { reference_solution: string }) | null> {
  const [row] = await sql<Array<ChallengeRow & { reference_solution: string }>>`
    select ${COLS(sql)}, c.reference_solution
    from challenges c join subjects s on s.id = c.subject_id join competencies k on k.id = c.competency_id
    where c.id = ${id} and ${visibleTo(sql, v)}`;
  return row ?? null;
}

/** Défi publié dont l'exercice est celui-ci (pour relier une tentative à son défi). */
export async function challengeOfExercise(sql: Sql | Exec, exerciseId: string): Promise<{ id: string; status: string } | null> {
  const [row] = await sql<{ id: string; status: string }[]>`select id, status from challenges where exercise_id = ${exerciseId}`;
  return row ?? null;
}

export interface TeacherChallengeRow extends ChallengeRow {
  generator: Record<string, unknown>; verification: Record<string, unknown>; reviewed_at: Date | null; reviewer_name: string | null;
  solves: number;
}

export async function listForTeacher(sql: Sql, subjectId: string, status?: string): Promise<TeacherChallengeRow[]> {
  return sql<TeacherChallengeRow[]>`
    select ${COLS(sql)}, c.generator, c.verification, c.reviewed_at, u.name as reviewer_name,
           (select count(*)::int from challenge_solves cs where cs.challenge_id = c.id) as solves
    from challenges c join subjects s on s.id = c.subject_id join competencies k on k.id = c.competency_id
    left join "user" u on u.id = c.reviewed_by
    where c.subject_id = ${subjectId} and (${status ?? null}::text is null or c.status = ${status ?? null})
    order by case c.status when 'proposed' then 0 when 'published' then 1 when 'rejected' then 2 else 3 end, c.created_at desc
    limit 500`;
}

/** Enregistre une proposition vérifiée : exercice « code » caché (is_challenge, brouillon) + défi « proposé ». */
export async function insertProposal(sql: Sql, a: {
  subjectId: string; subjectCode: string; competencyId: string; level: 1 | 2 | 3; xp: number; proposal: VerifiedProposal;
  generator: Record<string, unknown>; createdBy: string | null;
}): Promise<string> {
  const p = a.proposal;
  return sql.begin(async (tx) => {
    const [ex] = await tx<{ id: string }[]>`
      insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin,
                             author_name, is_challenge)
      values (${a.subjectId}, ${newExerciseCode(`${a.subjectCode}.defi`)}, 'code', ${a.level}, ${p.enonce},
              ${tx.json({ code: p.starter } as never)},
              ${tx.json({ function: p.fonction, tests: p.tests.map((t) => ({ inputs: t.entrees, output: t.sortie })) } as never)},
              ${tx.json(p.indices)}, ${p.explication}, 'draft', 'ai',
              ${`Proposition IA (${String(a.generator.model ?? 'modèle inconnu')}) — à valider`.slice(0, 160)}, true)
      returning id`;
    await tx`insert into exercise_competencies (exercise_id, competency_id) values (${ex.id}, ${a.competencyId})`;
    const [c] = await tx<{ id: string }[]>`
      insert into challenges (subject_id, competency_id, level, exercise_id, title, reference_solution, xp, status, generator,
                              verification, created_by)
      values (${a.subjectId}, ${a.competencyId}, ${a.level}, ${ex.id}, ${p.titre}, ${p.solution}, ${a.xp}, 'proposed',
              ${tx.json(a.generator as never)}, ${tx.json({ ...p.verification, ranAt: new Date().toISOString() } as never)}, ${a.createdBy})
      returning id`;
    return c.id;
  });
}

export interface SolveResult {
  /** true : cette réussite vient d'être enregistrée (points donnés maintenant). */
  awarded: boolean;
  solved: boolean;
  xp: number;
  attemptNo: number | null;
  newBadges: string[];
}

/**
 * Enregistre la réussite d'un défi À PARTIR DES TENTATIVES en base (première tentative juste) et les badges qui en
 * découlent. Idempotent : rappelé après une coupure, il ne donne rien deux fois (clés primaires, on conflict).
 */
export async function recordSolve(sql: Sql, studentId: string, challengeId: string): Promise<SolveResult> {
  return sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${'defi:' + studentId}, 0))`;
    const [c] = await tx<{ exercise_id: string; xp: number; status: string }[]>`select exercise_id, xp, status from challenges where id = ${challengeId}`;
    if (!c) return { awarded: false, solved: false, xp: 0, attemptNo: null, newBadges: [] };
    const [first] = await tx<{ attempt_no: number; created_at: Date }[]>`
      select attempt_no, created_at from exercise_attempts
      where student_id = ${studentId} and exercise_id = ${c.exercise_id} and correct order by attempt_no limit 1`;
    if (!first) return { awarded: false, solved: false, xp: 0, attemptNo: null, newBadges: [] };
    const ins = await tx`
      insert into challenge_solves (challenge_id, student_id, attempt_no, xp, solved_at)
      values (${challengeId}, ${studentId}, ${first.attempt_no}, ${c.xp}, ${first.created_at})
      on conflict do nothing returning 1`;
    const [solve] = await tx<{ xp: number; attempt_no: number }[]>`select xp, attempt_no from challenge_solves where challenge_id = ${challengeId} and student_id = ${studentId}`;
    const facts = await solveFacts(tx, studentId);
    const have = new Set((await tx<{ badge: string }[]>`select badge from student_badges where student_id = ${studentId}`).map((r) => r.badge));
    const fresh = newBadges(facts, have);
    for (const b of fresh) await tx`insert into student_badges (student_id, badge, challenge_id) values (${studentId}, ${b}, ${challengeId}) on conflict do nothing`;
    return { awarded: ins.length > 0, solved: true, xp: solve.xp, attemptNo: solve.attempt_no, newBadges: fresh };
  });
}

async function solveFacts(sql: Sql | Exec, studentId: string): Promise<SolveFact[]> {
  const rows = await sql<Array<{ challenge_id: string; competency_id: string; level: number; attempt_no: number }>>`
    select cs.challenge_id, c.competency_id, c.level, cs.attempt_no
    from challenge_solves cs join challenges c on c.id = cs.challenge_id where cs.student_id = ${studentId}`;
  return rows.map((r) => ({ challengeId: r.challenge_id, competencyId: r.competency_id, level: r.level, attemptNo: r.attempt_no }));
}

export interface StudentRewards {
  xp: number;
  solved: number;
  badges: Array<{ code: string; label: string; description: string; awardedAt: Date | null }>;
}

/** Points, nombre de défis réussis et badges (obtenus ET à obtenir, pour montrer les règles). */
export async function rewardsOf(sql: Sql, studentId: string | null): Promise<StudentRewards> {
  const got = new Map<string, Date>();
  let xp = 0;
  let solved = 0;
  if (studentId) {
    const [t] = await sql<{ xp: number; n: number }[]>`select coalesce(sum(xp), 0)::int as xp, count(*)::int as n from challenge_solves where student_id = ${studentId}`;
    xp = t.xp;
    solved = t.n;
    for (const r of await sql<{ badge: string; awarded_at: Date }[]>`select badge, awarded_at from student_badges where student_id = ${studentId}`) got.set(r.badge, r.awarded_at);
  }
  return { xp, solved, badges: BADGES.map((b) => ({ code: b.code, label: b.label, description: b.description, awardedAt: got.get(b.code) ?? null })) };
}

export interface LeaderboardEntry { rank: number; name: string; xp: number; solved: number; me: boolean }

/**
 * Classement d'une matière : étudiants INSCRITS à la matière, points des défis de cette matière seulement.
 * Seuls ceux qui ont au moins un défi réussi y figurent. Nom affiché : prénom et initiale.
 */
export async function leaderboard(sql: Sql, subjectId: string, meStudentId: string | null, limit = 10): Promise<{ top: LeaderboardEntry[]; me: LeaderboardEntry | null; participants: number }> {
  const rows = await sql<Array<{ student_id: string; name: string; xp: number; solved: number; last: Date }>>`
    select st.id as student_id, u.name, sum(cs.xp)::int as xp, count(*)::int as solved, max(cs.solved_at) as last
    from challenge_solves cs
    join challenges c on c.id = cs.challenge_id and c.subject_id = ${subjectId}
    join students st on st.id = cs.student_id
    join "user" u on u.id = st.user_id and u.role = 'student'
    join enrollments en on en.user_id = u.id and en.subject_id = ${subjectId}
    group by st.id, u.name`;
  const ranked = rankRows(rows.map((r) => ({ studentId: r.student_id, name: r.name, xp: r.xp, solved: r.solved, lastSolvedAt: r.last })));
  const view = (r: (typeof ranked)[number]): LeaderboardEntry => ({ rank: r.rank, name: displayName(r.name), xp: r.xp, solved: r.solved, me: r.studentId === meStudentId });
  const mine = ranked.find((r) => r.studentId === meStudentId);
  return { top: ranked.slice(0, limit).map(view), me: mine ? view(mine) : null, participants: ranked.length };
}
