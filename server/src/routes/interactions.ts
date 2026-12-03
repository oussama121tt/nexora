// DB.1 — POST /api/interactions : enregistrement générique d'une réponse (exercice, défi, quiz).
// Identité : pseudonyme x-nexora-session (l'authentification arrive avec AUTH.1).
// Idempotence : un submission_id déjà vu renvoie la ligne existante (200), sans doublon.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { DbUnavailableError, TEXT_ARRAY_OID, type Sql } from '../db/pool.js';
import { ensureStudent } from '../kt/pgHistoryStore.js';
import { DEFAULT_KT_CATALOG } from '../kt/catalogue.js';
import { headerIdentity } from './kt.js';
import type { IdentityDecision } from '../auth/identity.js';
import { SELF_REPORT_DENIED, selfReportAllowed, type SelfReportPolicy } from '../kt/selfReport.js';

export const INTERACTION_SOURCES = ['exercice', 'challenge', 'quiz'] as const;

export const interactionBody = z
  .object({
    submission_id: z.string().uuid(),
    question_id: z.string().min(1).max(64).nullish(),
    skill_ids: z.array(z.string().min(1).max(64)).min(1).max(4),
    correct: z.boolean(),
    attempts: z.number().int().min(0).max(10000).nullish(),
    response_time_ms: z.number().int().min(0).max(86_400_000).nullish(),
    hints: z.number().int().min(0).max(10000).default(0),
    source: z.enum(INTERACTION_SOURCES),
  })
  .strict()
  .refine((b) => new Set(b.skill_ids).size === b.skill_ids.length, {
    message: 'compétences en double',
    path: ['skill_ids'],
  });

export type ParsedInteraction = z.infer<typeof interactionBody>;

export interface InteractionRow {
  id: number;
  submission_id: string;
  question_id: string | null;
  skill_ids: string[];
  correct: boolean;
  attempts: number | null;
  response_time_ms: number | null;
  hints: number;
  source: string;
  created_at: Date;
}

/** Compétence ou question inconnue : 400. */
export class InvalidReferenceError extends Error {}

export type RecordOutcome = { created: boolean; row: InteractionRow } | { conflict: true };

export interface InteractionsRepo {
  record(pseudonym: string, input: ParsedInteraction): Promise<RecordOutcome>;
}

/** Implémentation Postgres : une transaction par réponse. */
export class PostgresInteractionsRepo implements InteractionsRepo {
  /** KT.4b : catalogue du moteur actif ; les compétences sont vérifiées et enregistrées dans ce catalogue. */
  constructor(private readonly sql: Sql, private readonly catalog: string = DEFAULT_KT_CATALOG) {}

  async record(pseudonym: string, input: ParsedInteraction): Promise<RecordOutcome> {
    try {
      return await this.sql.begin(async (tx) => {
        const studentId = await ensureStudent(tx, pseudonym);

        const skillIds = [...new Set(input.skill_ids)];
        const knownSkills = await tx<{ id: string }[]>`
          select coalesce(model_id, id) as id from skills
          where catalog_version = ${this.catalog} and coalesce(model_id, id) = any(${tx.array(skillIds, TEXT_ARRAY_OID)})`;
        if (knownSkills.length !== skillIds.length) throw new InvalidReferenceError('compétence inconnue');

        if (input.question_id) {
          const [question] = await tx`select id from questions where id = ${input.question_id}`;
          if (!question) throw new InvalidReferenceError('question inconnue');
        }

        const inserted = await tx<InteractionRow[]>`
          insert into interactions (submission_id, student_id, question_id, skill_ids, correct,
                                    attempts, response_time_ms, hints, source, catalog_version)
          values (
            ${input.submission_id}, ${studentId}, ${input.question_id ?? null},
            ${tx.array(skillIds, TEXT_ARRAY_OID)}, ${input.correct},
            ${input.attempts ?? null}, ${input.response_time_ms ?? null}, ${input.hints}, ${input.source},
            ${this.catalog}
          )
          on conflict (submission_id) do nothing
          returning id, submission_id, question_id, skill_ids, correct, attempts, response_time_ms, hints, source, created_at`;
        if (inserted.length > 0) return { created: true, row: inserted[0] };

        // Déjà enregistré : même étudiant → ligne existante ; autre étudiant → conflit (pas de fuite de données).
        const [existing] = await tx<(InteractionRow & { student_id: string })[]>`
          select id, submission_id, question_id, skill_ids, correct, attempts, response_time_ms, hints,
                 source, created_at, student_id
          from interactions where submission_id = ${input.submission_id}`;
        if (!existing || existing.student_id !== studentId) return { conflict: true as const };
        const { student_id: _owner, ...row } = existing;
        return { created: false, row };
      });
    } catch (err) {
      if (err instanceof InvalidReferenceError) throw err;
      throw new DbUnavailableError();
    }
  }
}

function makeSessionOf(identity: (request: FastifyRequest) => Promise<IdentityDecision>, policy: SelfReportPolicy) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<string | null> => {
    const d = await identity(request);
    if (!d.ok) {
      void reply.status(d.status).send({ error: d.error, code: d.code });
      return null;
    }
    // SEC.1 : « correct » est déclaré par le client ; refusé pour un compte avec la politique « demo ».
    if (!selfReportAllowed(policy, d)) {
      void reply.status(403).send(SELF_REPORT_DENIED);
      return null;
    }
    return d.key;
  };
}

export function interactionsRoutes(deps: {
  repo: InteractionsRepo | null;
  /** AUTH.1 : identité de la requête. Défaut : pseudonyme d'en-tête (démo). */
  identity?: (request: FastifyRequest) => Promise<IdentityDecision>;
  /** SEC.1 : défaut « all » (comportement d'avant) ; le serveur passe KT_SELF_REPORT (« demo » par défaut). */
  selfReport?: SelfReportPolicy;
}): FastifyPluginAsync {
  const sessionOf = makeSessionOf(deps.identity ?? headerIdentity, deps.selfReport ?? 'all');
  return async (fastify) => {
    fastify.post('/interactions', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      if (!deps.repo) {
        return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
      }
      const parsed = interactionBody.safeParse(request.body);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return reply.status(400).send({ error: `réponse invalide : ${issue?.path.join('.') || 'corps'}`, code: 'VALIDATION_ERROR' });
      }
      try {
        const outcome = await deps.repo.record(sid, parsed.data);
        if ('conflict' in outcome) {
          return reply.status(409).send({ error: 'submission_id déjà utilisé', code: 'SUBMISSION_CONFLICT' });
        }
        return reply.status(outcome.created ? 201 : 200).send(outcome.row);
      } catch (err) {
        if (err instanceof InvalidReferenceError) {
          return reply.status(400).send({ error: err.message, code: 'VALIDATION_ERROR' });
        }
        if (err instanceof DbUnavailableError) {
          return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        }
        throw err;
      }
    });
  };
}
