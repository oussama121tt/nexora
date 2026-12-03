// AGENTS — agent d'évaluation : exercices proposés par l'IA pour la banque, et quiz brouillon (docs/AGENTS.md).
//   - « code » : même générateur et même vérification par exécution que les défis (solution exécutée contre ses tests,
//     fonction vide en échec) ;
//   - « qcm » : AUCUNE vérification par exécution n'est possible : seules la forme (3 à 5 choix distincts, une bonne
//     réponse désignée, explication) et l'absence de choix vide sont contrôlées ; l'enseignant doit vérifier la
//     bonne réponse (c'est affiché).
// Tout est enregistré en BROUILLON (origin = ai) : rien n'est visible des étudiants avant la publication.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Sql } from '../db/pool.js';
import type { CodeExecutor } from '../learning/codeRunner.js';
import type { LLMMessage } from '../providers/llm/types.js';
import { buildExercise, newExerciseCode } from '../learning/authoring.js';
import { extractJson, generateProposal, LEVEL_LABELS, PROMPT_VERSION, type ChallengeSpec } from '../challenges/generate.js';
import type { JsonLlm } from '../challenges/llmJson.js';

export const QCM_PROMPT_VERSION = 'qcm-v1';

const qcmSchema = z.object({
  enonce: z.string().trim().min(10).max(1500),
  choix: z.array(z.string().trim().min(1).max(300)).min(3).max(5),
  bonne: z.number().int().min(0).max(4),
  indices: z.array(z.string().trim().min(3).max(400)).max(3).default([]),
  explication: z.string().trim().min(20).max(1500),
});
export type QcmProposal = z.infer<typeof qcmSchema>;

export function qcmPrompt(spec: ChallengeSpec): LLMMessage[] {
  const avoid = spec.avoidTitles.length ? `\nQuestions déjà proposées (n'en refais aucune) : ${spec.avoidTitles.slice(0, 15).map((t) => `« ${t.slice(0, 120)} »`).join(' ; ')}.` : '';
  return [
    { role: 'system', content: `Tu rédiges des questions à choix multiple pour des étudiants francophones d'une école d'ingénieurs.
Réponds UNIQUEMENT par un objet JSON : {"enonce": "...", "choix": ["...", "...", "...", "..."], "bonne": 0, "indices": ["..."], "explication": "..."}
Règles : 4 choix plausibles et distincts, UNE seule bonne réponse dont l'indice (à partir de 0) est « bonne » ; l'explication dit pourquoi la bonne réponse est juste et pourquoi les autres sont fausses ; pas de « toutes les réponses » ni « aucune ».` },
    { role: 'user', content: `Matière : ${spec.subjectName}\nCompétence : ${spec.competencyName}${spec.competencyGroup ? ` (partie « ${spec.competencyGroup} »)` : ''}\nNiveau : ${LEVEL_LABELS[spec.level]}.${avoid}` },
  ];
}

/** Contrôles de forme d'un QCM (liste vide = accepté). */
export function qcmProblems(p: QcmProposal): string[] {
  const out: string[] = [];
  if (p.bonne >= p.choix.length) out.push('la bonne réponse désignée n’existe pas');
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
  if (new Set(p.choix.map(norm)).size !== p.choix.length) out.push('deux choix identiques');
  if (p.choix.some((c) => /^(toutes|aucune)\b.*(réponses|ci-dessus)/i.test(c))) out.push('choix « toutes / aucune des réponses »');
  return out;
}

export async function generateQcm(spec: ChallengeSpec, llm: JsonLlm, maxTries = 3): Promise<{ ok: true; value: QcmProposal; tries: number } | { ok: false; reasons: string[] }> {
  const reasons: string[] = [];
  for (let t = 1; t <= maxTries; t++) {
    try {
      const r = qcmSchema.safeParse(extractJson(await llm.complete(qcmPrompt(spec), { maxTokens: 700 })));
      if (!r.success) { reasons.push(`essai ${t} : format inattendu (${r.error.issues[0].path.join('.')} : ${r.error.issues[0].message})`); continue; }
      const pb = qcmProblems(r.data);
      if (pb.length) { reasons.push(`essai ${t} : ${pb.join(' ; ')}`); continue; }
      return { ok: true, value: r.data, tries: t };
    } catch (e) {
      reasons.push(`essai ${t} : ${(e as Error).message.slice(0, 160)}`);
    }
  }
  return { ok: false, reasons };
}

export interface ContentJob {
  id: string; ownerId: string; subjectId: string; competencyId: string; competencyName: string; kind: 'qcm' | 'code';
  level: 1 | 2 | 3; levelLabel: string; count: number; quiz: boolean;
  status: 'queued' | 'running' | 'done' | 'failed'; processed: number; accepted: string[]; rejected: Array<{ reasons: string[] }>;
  quizId: string | null; error: string | null; model: string; createdAt: string; finishedAt: string | null;
}

/** File des générations (une à la fois) ; l'état est en mémoire, les brouillons acceptés sont en base. */
export class ContentJobs {
  private readonly jobs = new Map<string, ContentJob>();
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly deps: { sql: Sql; llm: JsonLlm; runner: CodeExecutor | null }) {}

  get model(): string { return this.deps.llm.model; }
  forSubject(subjectId: string): ContentJob[] { return [...this.jobs.values()].filter((j) => j.subjectId === subjectId).reverse(); }
  idle(): Promise<void> { return this.chain; }

  start(req: { ownerId: string; ownerName: string; subjectId: string; subjectCode: string; competencyId: string; kind: 'qcm' | 'code'; count: number; quiz: boolean; spec: ChallengeSpec }): ContentJob {
    const job: ContentJob = {
      id: randomUUID(), ownerId: req.ownerId, subjectId: req.subjectId, competencyId: req.competencyId, competencyName: req.spec.competencyName,
      kind: req.kind, level: req.spec.level, levelLabel: LEVEL_LABELS[req.spec.level], count: req.count, quiz: req.quiz,
      status: 'queued', processed: 0, accepted: [], rejected: [], quizId: null, error: null, model: this.deps.llm.model,
      createdAt: new Date().toISOString(), finishedAt: null,
    };
    this.jobs.set(job.id, job);
    this.chain = this.chain.then(() => this.run(job, req)).catch(() => undefined);
    return job;
  }

  private async insert(req: Parameters<ContentJobs['start']>[0], authoring: Record<string, unknown>, extra: { reference: string | null; generation: Record<string, unknown> }): Promise<string> {
    const { sql } = this.deps;
    const built = buildExercise({ ...authoring, competency_ids: [req.competencyId] } as never);
    if (!built.ok) throw new Error(built.errors.join(' ; '));
    const v = built.value;
    const [row] = await sql<{ id: string }[]>`
      insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation, status, origin,
                             author_id, author_name, reference_solution, generation)
      values (${req.subjectId}, ${newExerciseCode(`${req.subjectCode}.ia`)}, ${v.type}, ${v.difficulty}, ${v.statement},
              ${sql.json(v.content as never)}, ${sql.json(v.answer as never)}, ${sql.json(v.hints)}, ${v.explanation}, 'draft', 'ai',
              ${req.ownerId}, ${`Proposition IA (${this.deps.llm.model}) — à valider`.slice(0, 160)}, ${extra.reference}, ${sql.json(extra.generation as never)})
      returning id`;
    await sql`insert into exercise_competencies (exercise_id, competency_id) values (${row.id}, ${req.competencyId})`;
    return row.id;
  }

  private async run(job: ContentJob, req: Parameters<ContentJobs['start']>[0]): Promise<void> {
    job.status = 'running';
    try {
      for (let i = 0; i < req.count; i++) {
        const spec = { ...req.spec, avoidTitles: [...req.spec.avoidTitles] };
        const base = { provider: this.deps.llm.provider, model: this.deps.llm.model, generatedAt: new Date().toISOString() };
        if (req.kind === 'code') {
          if (!this.deps.runner) { job.rejected.push({ reasons: ['exécuteur Python désactivé : vérification impossible'] }); job.processed += 1; continue; }
          const out = await generateProposal(spec, { llm: this.deps.llm, runner: this.deps.runner });
          if (!out.ok) job.rejected.push({ reasons: out.reasons });
          else {
            const p = out.proposal;
            job.accepted.push(await this.insert(req, {
              type: 'code', difficulty: req.spec.level, statement: p.enonce, code: p.starter, function_name: p.fonction,
              tests: p.tests.map((t) => ({ inputs: t.entrees, output: t.sortie })), hints: p.indices, explanation: p.explication,
            }, { reference: p.solution, generation: { ...base, promptVersion: PROMPT_VERSION, tries: out.tries, verification: p.verification, title: p.titre } }));
            req.spec.avoidTitles.push(p.titre);
          }
        } else {
          const out = await generateQcm(spec, this.deps.llm);
          if (!out.ok) job.rejected.push({ reasons: out.reasons });
          else {
            const p = out.value;
            job.accepted.push(await this.insert(req, {
              type: 'qcm', difficulty: req.spec.level, statement: p.enonce, choices: p.choix, correct_index: p.bonne, hints: p.indices, explanation: p.explication,
            }, { reference: null, generation: { ...base, promptVersion: QCM_PROMPT_VERSION, tries: out.tries, verification: { executed: false, note: 'QCM : bonne réponse non vérifiable automatiquement' } } }));
            req.spec.avoidTitles.push(p.enonce);
          }
        }
        job.processed += 1;
      }
      if (req.quiz && job.accepted.length) {
        const { sql } = this.deps;
        const [q] = await sql<{ id: string }[]>`
          insert into assessments (subject_id, title, instructions, status, created_by)
          values (${req.subjectId}, ${`Quiz proposé par l’IA — ${req.spec.competencyName} (niveau ${LEVEL_LABELS[req.spec.level]})`.slice(0, 200)},
                  ${'Brouillon proposé par l’IA : relisez chaque question avant de publier.'}, 'draft', ${req.ownerId})
          returning id`;
        let pos = 0;
        for (const id of job.accepted) { pos += 1; await sql`insert into assessment_items (assessment_id, exercise_id, position) values (${q.id}, ${id}, ${pos})`; }
        job.quizId = q.id;
      }
      job.status = 'done';
    } catch (e) {
      job.status = 'failed';
      job.error = (e as Error).message.slice(0, 300);
    }
    job.finishedAt = new Date().toISOString();
  }
}
