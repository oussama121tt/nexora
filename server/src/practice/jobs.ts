// ENTRAÎNEMENT — génération des tests en arrière-plan, un test à la fois (LLM local sur CPU : lent).
// L'état est EN BASE (practice_tests.status) : la page le relit ; un redémarrage du serveur pendant une génération
// marque le test « échoué » avec la raison (rien n'est laissé « en cours » pour toujours).
import type { Sql } from '../db/pool.js';
import type { JsonLlm } from '../challenges/llmJson.js';
import type { CodeExecutor } from '../learning/codeRunner.js';
import { assignChoiceIds } from '../learning/grading.js';
import { generateQuestion, PRACTICE_PROMPT_VERSION, type QuestionType } from './generate.js';
import { pickPassages, understandDocument } from './understand.js';

export interface PracticeRequest {
  testId: string; userId: string; documentId: string; questionType: QuestionType; count: number; difficulty: 1 | 2 | 3; focus: string[];
}

export class PracticeJobs {
  private chain: Promise<void> = Promise.resolve();
  private queued = 0;

  constructor(private readonly deps: { sql: Sql; llm: JsonLlm; runner: CodeExecutor | null }) {}

  get model(): string { return this.deps.llm.model; }
  get waiting(): number { return this.queued; }
  idle(): Promise<void> { return this.chain; }

  /** À appeler au démarrage : les générations interrompues par un arrêt du serveur sont closes, avec la raison. */
  static async closeInterrupted(sql: Sql): Promise<number> {
    const rows = await sql`update practice_tests set status = 'failed', error = 'génération interrompue par un redémarrage du serveur : relancez le test'
      where status = 'generating' returning id`;
    return rows.length;
  }

  start(req: PracticeRequest): void {
    this.queued += 1;
    this.chain = this.chain.then(() => this.run(req)).catch(() => undefined).finally(() => { this.queued -= 1; });
  }

  private async run(req: PracticeRequest): Promise<void> {
    const { sql } = this.deps;
    const t0 = Date.now();
    try {
      const u = await understandDocument(sql, req.documentId, req.userId);
      if (!u) throw new Error('document introuvable');
      if (!u.passages.length) throw new Error('aucun passage assez long dans ce document pour en tirer une question');
      const passages = pickPassages(u.passages, req.count, req.focus);
      const rejected: Array<{ ref: string; reasons: string[] }> = [];
      const avoid: string[] = [];
      let position = 0;
      for (const p of passages) {
        const out = await generateQuestion(req.questionType, p, req.difficulty, avoid, { llm: this.deps.llm, runner: this.deps.runner });
        if (!out.ok) { rejected.push({ ref: p.ref, reasons: out.reasons }); continue; }
        const q = out.value;
        avoid.push(q.statement);
        position += 1;
        let content = q.content;
        let answer = q.answer;
        if (q.type === 'qcm') {
          const choices = q.content.choices as string[];
          const ids = assignChoiceIds(choices);
          content = { choices, choice_ids: ids };
          answer = { correct_index: q.answer.correct_index, correct_id: ids[q.answer.correct_index as number] };
        }
        await sql`
          insert into practice_questions (test_id, position, type, statement, content, answer, explanation, source_chunk_id, source_ref, source_excerpt)
          values (${req.testId}, ${position}, ${q.type}, ${q.statement}, ${sql.json(content as never)}, ${sql.json(answer as never)},
                  ${q.explanation}, ${q.source.chunkId}, ${q.source.ref}, ${q.source.excerpt})`;
      }
      const generation = {
        model: this.deps.llm.model, provider: this.deps.llm.provider, promptVersion: PRACTICE_PROMPT_VERSION,
        ms: Date.now() - t0, asked: req.count, accepted: position, rejected, python: u.python, competencies: u.competencies,
      };
      if (position === 0) {
        await sql`update practice_tests set status = 'failed', error = ${`aucune question n’a passé les contrôles (${rejected.length} essai(s) écarté(s))`}, generation = ${sql.json(generation as never)} where id = ${req.testId}`;
      } else {
        await sql`update practice_tests set status = 'ready', generation = ${sql.json(generation as never)} where id = ${req.testId}`;
      }
    } catch (e) {
      await sql`update practice_tests set status = 'failed', error = ${(e as Error).message.slice(0, 300)} where id = ${req.testId}`;
    }
  }
}
