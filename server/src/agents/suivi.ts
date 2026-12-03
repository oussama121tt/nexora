// AGENTS — agent de suivi et d'alerte (docs/AGENTS.md). Il observe les activités RÉELLEMENT enregistrées et crée des
// signaux internes selon des RÈGLES EXPLICITES. Ce ne sont pas des prédictions : aucun modèle de risque n'a été
// entraîné ni évalué. Sans données suffisantes, aucune règle ne se déclenche.
//   R1 « échecs répétés »   : les N dernières PREMIÈRES réponses d'un étudiant sur une compétence sont incorrectes ;
//   R2 « baisse des résultats » : dans une matière, réussite des W dernières premières réponses inférieure d'au moins
//                              D points à celle des W précédentes ;
//   R3 « inactivité »       : aucune réponse dans une matière depuis J jours, pour un étudiant inscrit qui avait déjà
//                              répondu dans cette matière.
// Au plus un signal actif par (étudiant, matière, règle, compétence) ; il se ferme de lui-même quand la condition
// cesse (réponse juste, réussite remontée, activité reprise), avec la raison de la fermeture.
import type { Sql } from '../db/pool.js';
import type { AttemptRecordedEvent } from '../learning/events.js';
import { studentIdFor } from '../learning/repo.js';
import type { Agent, AgentContext } from './coordinator.js';

export const SUIVI_RULES = {
  echecsRepetes: { consecutive: 3 },
  baisse: { window: 5, drop: 0.4 },
  inactivite: { days: 14 },
} as const;

export type AlertRule = 'echecs-repetes' | 'baisse-resultats' | 'inactivite';
export const RULE_LABELS: Record<AlertRule, string> = {
  'echecs-repetes': 'Échecs répétés',
  'baisse-resultats': 'Baisse des résultats',
  'inactivite': 'Inactivité',
};

export interface Answer { correct: boolean; at: Date; statement: string }

const day = (d: Date) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: 'Europe/Paris' });

/** R1 : les `n` dernières premières réponses sont toutes incorrectes. */
export function repeatedFailures(seq: Answer[], n: number = SUIVI_RULES.echecsRepetes.consecutive): Answer[] | null {
  if (seq.length < n) return null;
  const last = seq.slice(-n);
  return last.every((a) => !a.correct) ? last : null;
}

/** R2 : baisse d'au moins `drop` entre les `w` premières réponses précédentes et les `w` dernières. */
export function resultDrop(seq: Answer[], w: number = SUIVI_RULES.baisse.window, drop: number = SUIVI_RULES.baisse.drop): { before: number; after: number } | null {
  if (seq.length < 2 * w) return null;
  const rate = (xs: Answer[]) => xs.filter((a) => a.correct).length / xs.length;
  const after = rate(seq.slice(-w));
  const before = rate(seq.slice(-2 * w, -w));
  return before - after >= drop - 1e-9 ? { before, after } : null;
}

async function firstAnswers(sql: Sql, studentId: string, where: { competencyId?: string; subjectId?: string }): Promise<Answer[]> {
  const rows = where.competencyId
    ? await sql<Array<{ correct: boolean; created_at: Date; statement: string }>>`
        select a.correct, a.created_at, e.statement from exercise_attempts a
        join exercise_competencies ec on ec.exercise_id = a.exercise_id and ec.competency_id = ${where.competencyId}
        join exercises e on e.id = a.exercise_id
        where a.student_id = ${studentId} and a.attempt_no = 1 order by a.created_at, a.id`
    : await sql<Array<{ correct: boolean; created_at: Date; statement: string }>>`
        select a.correct, a.created_at, e.statement from exercise_attempts a
        join exercises e on e.id = a.exercise_id and e.subject_id = ${where.subjectId!}
        where a.student_id = ${studentId} and a.attempt_no = 1 order by a.created_at, a.id`;
  return rows.map((r) => ({ correct: r.correct, at: r.created_at, statement: r.statement }));
}

const NIL = '00000000-0000-0000-0000-000000000000';

/** Crée le signal s'il n'y en a pas déjà un actif (index unique partiel). true si créé. */
export async function raiseAlert(sql: Sql, a: { studentId: string; subjectId: string; competencyId: string | null; rule: AlertRule; reason: string; evidence: Record<string, unknown> }): Promise<boolean> {
  const r = await sql`
    insert into student_alerts (student_id, subject_id, competency_id, rule, reason, evidence)
    values (${a.studentId}, ${a.subjectId}, ${a.competencyId}, ${a.rule}, ${a.reason}, ${sql.json(a.evidence as never)})
    -- Constante écrite en dur (pas en paramètre) : avec les instructions préparées (PERF.2), un paramètre n'est plus
    -- reconnu comme l'expression de l'index unique partiel (migration 014) et Postgres refuse le « on conflict ».
    on conflict (student_id, subject_id, rule, coalesce(competency_id, '00000000-0000-0000-0000-000000000000'::uuid)) where status <> 'resolved' do nothing
    returning 1`;
  return r.length > 0;
}

/** Ferme le signal actif correspondant, avec la raison. true si un signal a été fermé. */
export async function resolveAlert(sql: Sql, a: { studentId: string; subjectId: string; competencyId: string | null; rule: AlertRule; resolution: string }): Promise<boolean> {
  const r = await sql`
    update student_alerts set status = 'resolved', resolution = ${a.resolution}, resolved_at = now(), updated_at = now()
    where student_id = ${a.studentId} and subject_id = ${a.subjectId} and rule = ${a.rule}
      and coalesce(competency_id, ${NIL}::uuid) = coalesce(${a.competencyId}::uuid, ${NIL}::uuid) and status <> 'resolved'
    returning 1`;
  return r.length > 0;
}

export const suiviAgent: Agent = {
  name: 'suivi',

  async onAttempt(e: AttemptRecordedEvent, ctx: AgentContext) {
    const { sql } = ctx;
    const studentId = await studentIdFor(sql, e.studentKey);
    if (!studentId) return { skipped: 'étudiant inconnu' };
    const out = { raised: [] as string[], resolved: [] as string[] };
    // R3 : une réponse dans la matière met fin à l'inactivité.
    if (await resolveAlert(sql, { studentId, subjectId: e.subjectId, competencyId: null, rule: 'inactivite', resolution: `activité reprise le ${day(e.at)}` })) out.resolved.push('inactivite');
    // Seule une PREMIÈRE réponse change les règles R1 et R2 (mêmes données que celles lues par simpleKT).
    if (e.attemptNo !== 1) return out;
    for (const competencyId of e.competencyIds) {
      const [c] = await sql<{ name: string }[]>`select name from competencies where id = ${competencyId}`;
      const seq = await firstAnswers(sql, studentId, { competencyId });
      const fails = repeatedFailures(seq);
      if (fails) {
        const reason = `${fails.length} premières réponses incorrectes de suite en « ${c?.name ?? 'compétence'} » (du ${day(fails[0].at)} au ${day(fails[fails.length - 1].at)}).`;
        if (await raiseAlert(sql, { studentId, subjectId: e.subjectId, competencyId, rule: 'echecs-repetes', reason, evidence: { rule: SUIVI_RULES.echecsRepetes, answers: fails.map((f) => ({ at: f.at, statement: f.statement.slice(0, 160), correct: f.correct })) } })) out.raised.push(`echecs-repetes:${competencyId}`);
      } else if (seq.length && seq[seq.length - 1].correct) {
        if (await resolveAlert(sql, { studentId, subjectId: e.subjectId, competencyId, rule: 'echecs-repetes', resolution: `première réponse juste le ${day(seq[seq.length - 1].at)}` })) out.resolved.push(`echecs-repetes:${competencyId}`);
      }
    }
    const [s] = await sql<{ name: string }[]>`select name from subjects where id = ${e.subjectId}`;
    const seq = await firstAnswers(sql, studentId, { subjectId: e.subjectId });
    const dropped = resultDrop(seq);
    const w = SUIVI_RULES.baisse.window;
    if (dropped) {
      const reason = `Réussite des premières réponses en baisse dans « ${s?.name ?? 'la matière'} » : ${Math.round(dropped.after * w)}/${w} sur les ${w} dernières, contre ${Math.round(dropped.before * w)}/${w} sur les ${w} précédentes.`;
      if (await raiseAlert(sql, { studentId, subjectId: e.subjectId, competencyId: null, rule: 'baisse-resultats', reason, evidence: { rule: SUIVI_RULES.baisse, before: dropped.before, after: dropped.after, answers: seq.slice(-2 * w).map((a) => ({ at: a.at, correct: a.correct })) } })) out.raised.push('baisse-resultats');
    } else if (seq.length >= 2 * w) {
      if (await resolveAlert(sql, { studentId, subjectId: e.subjectId, competencyId: null, rule: 'baisse-resultats', resolution: `réussite remontée (${seq.slice(-w).filter((a) => a.correct).length}/${w} sur les ${w} dernières)` })) out.resolved.push('baisse-resultats');
    }
    return out;
  },

  async onSweep(ctx: AgentContext) {
    const { sql } = ctx;
    const days = SUIVI_RULES.inactivite.days;
    const limit = new Date(ctx.now().getTime() - days * 86_400_000);
    // Étudiants inscrits (compte étudiant, matière active) ayant déjà répondu dans la matière, sans réponse depuis J jours.
    const rows = await sql<Array<{ student_id: string; subject_id: string; subject_name: string; last: Date }>>`
      select st.id as student_id, e.subject_id, s.name as subject_name, max(a.created_at) as last
      from exercise_attempts a
      join exercises e on e.id = a.exercise_id
      join subjects s on s.id = e.subject_id and s.archived_at is null
      join students st on st.id = a.student_id
      join "user" u on u.id = st.user_id and u.role = 'student'
      join enrollments en on en.user_id = u.id and en.subject_id = e.subject_id
      group by st.id, e.subject_id, s.name
      having max(a.created_at) < ${limit}`;
    let raised = 0;
    for (const r of rows) {
      const n = Math.floor((ctx.now().getTime() - new Date(r.last).getTime()) / 86_400_000);
      if (await raiseAlert(sql, { studentId: r.student_id, subjectId: r.subject_id, competencyId: null, rule: 'inactivite', reason: `Aucune réponse dans « ${r.subject_name} » depuis ${n} jours (dernière le ${day(new Date(r.last))}).`, evidence: { rule: SUIVI_RULES.inactivite, lastActivity: r.last, days: n } })) raised += 1;
    }
    return { checked: rows.length, raised };
  },
};
