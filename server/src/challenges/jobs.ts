// DEFI.1 — file des générations de défis. Un LLM local sur CPU est lent (souvent plusieurs minutes par
// proposition) : la génération tourne en arrière-plan, une demande à la fois, et l'enseignant suit l'avancement.
// L'état des demandes est en mémoire (perdu au redémarrage du serveur) ; les propositions acceptées, elles,
// sont enregistrées en base au fur et à mesure.
import { randomUUID } from 'node:crypto';
import type { CodeExecutor } from '../learning/codeRunner.js';
import { generateProposal, LEVEL_LABELS, PROMPT_VERSION, type ChallengeSpec, type VerifiedProposal } from './generate.js';
import type { JsonLlm } from './llmJson.js';

export interface JobRequest {
  ownerId: string;
  subjectId: string;
  competencyId: string;
  level: 1 | 2 | 3;
  count: number;
  spec: ChallengeSpec;
}

export interface JobState {
  id: string;
  ownerId: string;
  subjectId: string;
  competencyId: string;
  competencyName: string;
  level: 1 | 2 | 3;
  levelLabel: string;
  count: number;
  status: 'queued' | 'running' | 'done' | 'failed';
  /** Propositions traitées (acceptées ou refusées). */
  processed: number;
  accepted: string[];
  rejected: Array<{ reasons: string[] }>;
  error: string | null;
  model: string;
  createdAt: string;
  finishedAt: string | null;
}

export interface JobDeps {
  llm: JsonLlm;
  runner: CodeExecutor;
  /** Enregistre une proposition vérifiée ; renvoie l'identifiant du défi. */
  save: (req: JobRequest, p: VerifiedProposal, generator: Record<string, unknown>) => Promise<string>;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

const MAX_KEPT = 50;

export class ChallengeJobs {
  private readonly jobs = new Map<string, JobState>();
  private readonly queue: Array<{ state: JobState; req: JobRequest }> = [];
  private running = false;

  constructor(private readonly deps: JobDeps) {}

  get model(): string {
    return this.deps.llm.model;
  }

  start(req: JobRequest): JobState {
    const state: JobState = {
      id: randomUUID(), ownerId: req.ownerId, subjectId: req.subjectId, competencyId: req.competencyId,
      competencyName: req.spec.competencyName, level: req.level, levelLabel: LEVEL_LABELS[req.level], count: req.count,
      status: 'queued', processed: 0, accepted: [], rejected: [], error: null, model: this.deps.llm.model,
      createdAt: new Date().toISOString(), finishedAt: null,
    };
    this.jobs.set(state.id, state);
    this.queue.push({ state, req });
    this.prune();
    void this.drain();
    return state;
  }

  get(id: string): JobState | null {
    return this.jobs.get(id) ?? null;
  }

  /** Demandes récentes d'une matière (les plus récentes d'abord). */
  forSubject(subjectId: string): JobState[] {
    return [...this.jobs.values()].filter((j) => j.subjectId === subjectId).reverse();
  }

  /** Attend la fin de la file (tests). */
  async idle(): Promise<void> {
    while (this.running || this.queue.length) await new Promise((r) => setTimeout(r, 10));
  }

  private prune(): void {
    const done = [...this.jobs.values()].filter((j) => j.status === 'done' || j.status === 'failed');
    for (const j of done.slice(0, Math.max(0, this.jobs.size - MAX_KEPT))) this.jobs.delete(j.id);
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length) {
        const { state, req } = this.queue.shift()!;
        state.status = 'running';
        try {
          for (let i = 0; i < req.count; i++) {
            const spec = { ...req.spec, avoidTitles: [...req.spec.avoidTitles] };
            const out = await generateProposal(spec, { llm: this.deps.llm, runner: this.deps.runner });
            if (out.ok) {
              const generator = { provider: this.deps.llm.provider, model: this.deps.llm.model, promptVersion: PROMPT_VERSION, tries: out.tries, ms: out.ms, generatedAt: new Date().toISOString() };
              const id = await this.deps.save(req, out.proposal, generator);
              state.accepted.push(id);
              req.spec.avoidTitles.push(out.proposal.titre);
            } else {
              state.rejected.push({ reasons: out.reasons });
            }
            state.processed += 1;
            this.deps.log?.('proposition de défi', { job: state.id, ok: out.ok, tries: out.tries, ms: out.ms });
          }
          state.status = 'done';
        } catch (err) {
          state.status = 'failed';
          state.error = (err as Error).message.slice(0, 300);
        }
        state.finishedAt = new Date().toISOString();
      }
    } finally {
      this.running = false;
    }
  }
}
