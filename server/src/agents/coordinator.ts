// AGENTS — coordination (docs/AGENTS.md). Après chaque tentative enregistrée (événement « attempt.recorded »), les
// agents concernés la traitent DANS L'ORDRE, chacun une seule fois : une ligne agent_runs (agent, submission_id)
// est réservée avant le traitement (clé primaire), si bien qu'un événement émis deux fois, ou traité par deux
// processus, ne produit rien en double. Une vérification périodique (inactivité…) passe par le même journal.
// Un agent en erreur n'arrête ni les autres agents ni la réponse à l'étudiant : l'erreur est journalisée.
// SYNC.2 — une erreur de base (réservation, mise à jour finale, vérification périodique) ne fait jamais tomber le
// processus : elle est journalisée par un code court, la tâche vaut 'error', et la file continue avec l'événement suivant.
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

/** Code court d'une erreur (code Postgres, sinon nom) : jamais le message, qui peut contenir une adresse de connexion. */
function shortCode(err: unknown): string {
  const e = err as { code?: unknown; name?: unknown } | null | undefined;
  if (e && typeof e.code === 'string' && e.code) return e.code;
  if (e && typeof e.name === 'string' && e.name) return e.name;
  return 'inconnu';
}

function errorText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 500);
}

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
    return events.onAttemptRecorded((e) => this.enqueue('attempt.recorded', () => this.handle(e)));
  }

  /**
   * Ajoute une tâche à la file. Un échec précédent est ignoré (la tâche s'exécute quand même) et l'échec de cette
   * tâche est journalisé : la file ne reste jamais rejetée, aucune promesse rejetée n'échappe au coordinateur.
   */
  private enqueue(label: string, task: () => Promise<unknown>): Promise<void> {
    this.queue = this.queue
      .catch(() => undefined)
      .then(() => task())
      .then(() => undefined)
      .catch((err) => {
        console.warn(`agents : ${label} en échec (code ${shortCode(err)})`);
      });
    return this.queue;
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
    const tick = () => { void this.enqueue('vérification périodique', () => this.sweep()); };
    setTimeout(tick, firstDelayMs).unref();
    this.timer = setInterval(tick, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Réservation, traitement, mise à jour finale. Ne lève jamais : une erreur de base vaut 'error' (journalisée).
   * Une ligne restée 'running' (arrêt pendant le traitement, mise à jour finale impossible) n'est pas retraitée,
   * et une ligne 'error' n'est pas retentée (docs/AGENTS.md).
   */
  private async run(agent: AgentName, key: string, fn: () => Promise<Record<string, unknown>>): Promise<RunOutcome> {
    let claimed: readonly unknown[];
    try {
      claimed = await this.sql`
        insert into agent_runs (agent, event_key, status) values (${agent}, ${key}, 'running')
        on conflict (agent, event_key) do nothing returning 1`;
    } catch (err) {
      console.warn(`agents : réservation impossible pour ${agent} (code ${shortCode(err)})`);
      return 'error';
    }
    if (!claimed.length) return 'already';

    let detail: Record<string, unknown> = {};
    let failure: { err: unknown } | null = null;
    try {
      detail = await fn();
    } catch (err) {
      failure = { err };
    }
    try {
      if (failure) {
        await this.sql`update agent_runs set status = 'error', error = ${errorText(failure.err)}, finished_at = now() where agent = ${agent} and event_key = ${key}`;
      } else {
        await this.sql`update agent_runs set status = 'done', detail = ${this.sql.json(detail as never)}, finished_at = now() where agent = ${agent} and event_key = ${key}`;
      }
    } catch (err) {
      console.warn(`agents : mise à jour finale impossible pour ${agent} (code ${shortCode(err)})`);
      return 'error';
    }
    return failure ? 'error' : 'done';
  }
}
