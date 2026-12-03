// AGENTS — coordination (docs/AGENTS.md). Après chaque tentative enregistrée (événement « attempt.recorded »), les
// agents concernés la traitent DANS L'ORDRE, chacun une seule fois : une ligne agent_runs (agent, submission_id)
// est réservée avant le traitement (clé primaire), si bien qu'un événement émis deux fois, ou traité par deux
// processus, ne produit rien en double. Une vérification périodique (inactivité…) passe par le même journal.
// Un agent en erreur n'arrête ni les autres agents ni la réponse à l'étudiant : l'erreur est journalisée.
import type { Sql } from '../db/pool.js';
import type { AttemptRecordedEvent, LearningEvents } from '../learning/events.js';

export type AgentName = 'pedagogique' | 'evaluation' | 'personnalisation' | 'suivi';

export interface AgentContext {
  sql: Sql;
  now: () => Date;
}

export interface Agent {
  name: AgentName;
  /** Traitement d'une tentative ; renvoie un résumé enregistré dans agent_runs.detail. */
  onAttempt?(e: AttemptRecordedEvent, ctx: AgentContext): Promise<Record<string, unknown>>;
  /** Vérification périodique (par exemple l'inactivité, qui ne naît d'aucune tentative). */
  onSweep?(ctx: AgentContext): Promise<Record<string, unknown>>;
}

export type RunOutcome = 'done' | 'error' | 'already';

export class AgentCoordinator {
  private timer: NodeJS.Timeout | null = null;
  private queue: Promise<void> = Promise.resolve();

  /** sweepPrefix : préfixe de la clé des vérifications périodiques (tests : clé distincte de celle du serveur). */
  constructor(private readonly sql: Sql, readonly agents: Agent[], private readonly now: () => Date = () => new Date(), private readonly sweepPrefix = 'verification') {}

  private get ctx(): AgentContext {
    return { sql: this.sql, now: this.now };
  }

  /** Abonnement à attempt.recorded. Les événements sont traités l'un après l'autre (file), dans leur ordre d'arrivée. */
  attach(events: LearningEvents): () => void {
    return events.onAttemptRecorded((e) => {
      this.queue = this.queue.then(() => this.handle(e).then(() => undefined), () => undefined);
      return this.queue;
    });
  }

  /** Attend la fin des traitements en file (tests). */
  idle(): Promise<void> {
    return this.queue;
  }

  async handle(e: AttemptRecordedEvent): Promise<Record<string, RunOutcome>> {
    const out: Record<string, RunOutcome> = {};
    for (const a of this.agents) {
      if (!a.onAttempt) continue;
      out[a.name] = await this.run(a.name, e.submissionId, () => a.onAttempt!(e, this.ctx));
    }
    return out;
  }

  /** Vérification périodique : une par heure au plus (clé « verification:AAAA-MM-JJTHH »). */
  async sweep(): Promise<Record<string, RunOutcome>> {
    const key = `${this.sweepPrefix}:${this.now().toISOString().slice(0, 13)}`;
    const out: Record<string, RunOutcome> = {};
    for (const a of this.agents) {
      if (!a.onSweep) continue;
      out[a.name] = await this.run(a.name, key, () => a.onSweep!(this.ctx));
    }
    return out;
  }

  start(intervalMs: number, firstDelayMs = 60_000): void {
    const tick = () => { this.queue = this.queue.then(() => this.sweep().then(() => undefined), () => undefined); };
    setTimeout(tick, firstDelayMs).unref();
    this.timer = setInterval(tick, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async run(agent: AgentName, key: string, fn: () => Promise<Record<string, unknown>>): Promise<RunOutcome> {
    const claimed = await this.sql`
      insert into agent_runs (agent, event_key, status) values (${agent}, ${key}, 'running')
      on conflict (agent, event_key) do nothing returning 1`;
    if (!claimed.length) return 'already';
    try {
      const detail = await fn();
      await this.sql`update agent_runs set status = 'done', detail = ${this.sql.json(detail as never)}, finished_at = now() where agent = ${agent} and event_key = ${key}`;
      return 'done';
    } catch (err) {
      await this.sql`update agent_runs set status = 'error', error = ${(err as Error).message.slice(0, 500)}, finished_at = now() where agent = ${agent} and event_key = ${key}`;
      return 'error';
    }
  }
}
