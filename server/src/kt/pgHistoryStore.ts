// DB.1 — historique KT persistant dans Postgres (table interactions, source 'kt-panel' ou 'example').
// Étudiant = pseudonyme (en-tête x-nexora-session). Aucun nom ni e-mail n'est stocké ici.
// Toute erreur de base devient DbUnavailableError (503 côté routes), sans détail de connexion.
import { randomUUID } from 'node:crypto';
import { withOneRetry } from '../db/retry.js';
import { DbUnavailableError, TEXT_ARRAY_OID, type Exec, type Sql } from '../db/pool.js';
import { DEFAULT_KT_CATALOG } from './catalogue.js';
import { DB_HISTORY_WINDOW, SubmissionConflictError, type AnswerOutcome, type KtHistoryStore } from './historyStore.js';
import type { HistoryItem, KtProfile } from './profile.js';
import { isAccountKey } from '../auth/identity.js';

const PROFILE_CACHE_MAX = 1000;
const DEMO_SOURCES = ['kt-panel', 'example'];
const MAX_SKILLS_PER_INTERACTION = 4;

interface HistoryRow {
  question_id: string | null;
  skill_ids: string[];
  correct: boolean;
}

/** Crée (ou retrouve) la ligne students du pseudonyme. Ne renvoie que l'identifiant interne. */
export async function ensureStudent(exec: Exec, pseudonym: string): Promise<string> {
  const [row] = await exec<{ id: string }[]>`
    insert into students (pseudonym) values (${pseudonym})
    on conflict (pseudonym) do update set pseudonym = excluded.pseudonym
    returning id`;
  return row.id;
}

/**
 * Les DB_HISTORY_WINDOW dernières interactions du pseudonyme, dans l'ordre (created_at, id).
 * SEC.1 : gradedOnly = seulement les réponses corrigées par le serveur (liées à une tentative d'exercice).
 */
async function readHistory(exec: Exec, pseudonym: string, catalog: string, gradedOnly = false): Promise<HistoryItem[]> {
  const rows = await exec<HistoryRow[]>`
    select question_id, skill_ids, correct from (
      select i.question_id, i.skill_ids, i.correct, i.created_at, i.id
      from interactions i
      join students s on s.id = i.student_id
      where s.pseudonym = ${pseudonym} and i.catalog_version = ${catalog}
        and (${!gradedOnly} or exists (select 1 from exercise_attempts a where a.interaction_id = i.id))
      order by i.created_at desc, i.id desc
      limit ${DB_HISTORY_WINDOW}
    ) recent
    order by created_at asc, id asc`;
  return rows.map((r) => ({ question: r.question_id ?? '', kcs: r.skill_ids, correct: r.correct ? 1 : 0 }));
}

/**
 * Insère une réponse de l'historique. La question est liée seulement si elle existe (sinon nouvelle).
 * Renvoie false si ce submissionId existe déjà (rien n'est ajouté : nouvel essai).
 */
async function insertHistoryItem(
  exec: Exec,
  studentId: string,
  item: HistoryItem,
  source: 'kt-panel' | 'example',
  catalog: string,
  submissionId: string = randomUUID(),
): Promise<boolean> {
  const skills = item.kcs.slice(0, MAX_SKILLS_PER_INTERACTION);
  const inserted = await exec`
    insert into interactions (submission_id, student_id, question_id, skill_ids, correct, source, catalog_version)
    values (
      ${submissionId},
      ${studentId},
      (select id from questions where id = ${item.question || null}),
      ${exec.array(skills, TEXT_ARRAY_OID)},
      ${item.correct === 1},
      ${source},
      ${catalog}
    )
    on conflict (submission_id) do nothing
    returning id`;
  return inserted.length > 0;
}

export class PostgresHistoryStore implements KtHistoryStore {
  readonly kind = 'postgres' as const;
  /** Profil du dernier calcul par session : le prompt du tuteur le lit sans attendre la base. */
  private readonly profiles = new Map<string, KtProfile>();

  /**
   * KT.4b : catalogue du moteur actif ; seules ses interactions sont lues et envoyées au moteur.
   * SEC.1 : gradedOnlyForAccounts = pour une clé de compte (« acct-… »), simpleKT ne lit que les réponses corrigées
   * par le serveur ; les réponses auto-déclarées (panneau KT, /api/interactions) restent en base mais sont ignorées.
   */
  constructor(
    private readonly sql: Sql,
    private readonly catalog: string = DEFAULT_KT_CATALOG,
    private readonly gradedOnlyForAccounts = false,
  ) {}

  private gradedOnly(sid: string): boolean {
    return this.gradedOnlyForAccounts && isAccountKey(sid);
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof SubmissionConflictError) throw err;
      throw new DbUnavailableError();
    }
  }

  async withAnswer(sid: string, answer: HistoryItem, submissionId: string): Promise<AnswerOutcome> {
    // Idempotent (insert on conflict + submission_id) : un nouvel essai après coupure est sans effet.
    return this.run(() => withOneRetry(() =>
      this.sql.begin(async (tx): Promise<AnswerOutcome> => {
        const studentId = await ensureStudent(tx, sid);
        const created = await insertHistoryItem(tx, studentId, answer, 'kt-panel', this.catalog, submissionId);
        if (!created) {
          // Déjà enregistré : même étudiant → nouvel essai sans doublon ; autre étudiant → conflit.
          const [owner] = await tx<{ student_id: string }[]>`
            select student_id from interactions where submission_id = ${submissionId}`;
          if (!owner || owner.student_id !== studentId) throw new SubmissionConflictError();
        }
        return { history: await readHistory(tx, sid, this.catalog, this.gradedOnly(sid)), created };
      })),
    );
  }

  async history(sid: string): Promise<HistoryItem[]> {
    return this.run(() => withOneRetry(() => readHistory(this.sql, sid, this.catalog, this.gradedOnly(sid))));
  }

  async loadExample(sid: string, items: HistoryItem[]): Promise<HistoryItem[]> {
    return this.run(() =>
      this.sql.begin(async (tx) => {
        await tx`
          delete from interactions
          where student_id = (select id from students where pseudonym = ${sid})
            and source = any(${tx.array(DEMO_SOURCES, TEXT_ARRAY_OID)})
          and catalog_version = ${this.catalog}`;
        if (items.length > 0) {
          const studentId = await ensureStudent(tx, sid);
          for (const item of items) await insertHistoryItem(tx, studentId, item, 'example', this.catalog);
        }
        return readHistory(tx, sid, this.catalog, this.gradedOnly(sid));
      }),
    );
  }

  async reset(sid: string): Promise<void> {
    await this.run(() =>
      this.sql`
        delete from interactions
        where student_id = (select id from students where pseudonym = ${sid})
          and source = any(${this.sql.array(DEMO_SOURCES, TEXT_ARRAY_OID)})
          and catalog_version = ${this.catalog}`,
    );
    this.profiles.delete(sid);
  }

  profile(sid: string): KtProfile | null {
    return this.profiles.get(sid) ?? null;
  }

  commit(sid: string, _history: HistoryItem[], profile: KtProfile, _submissionId?: string): void {
    // L'historique est déjà en base : seul le profil (cache borné) est mémorisé.
    this.profiles.delete(sid);
    this.profiles.set(sid, profile);
    if (this.profiles.size > PROFILE_CACHE_MAX) {
      const oldest = this.profiles.keys().next().value;
      if (oldest !== undefined) this.profiles.delete(oldest);
    }
  }
}
