// NEXORA-KT — routes /api/kt/* (lien avec le moteur simpleKT). Voir docs/KT.md.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { KtUnavailableError, type KtClient, type KtMeta } from '../kt/ktClient.js';
import { analyse, buildPromptBlock, emptyProfile, type HistoryItem, type KtProfile, type KtSkill } from '../kt/profile.js';
import { analyseOptions, applyCatalogue, publicSkills, type CatalogueIndex, type CatalogueSource } from '../kt/catalogue.js';
import { inScope, recordAnswer, skillsById, UnknownSkillError } from '../kt/record.js';
import { profileFor } from '../kt/profileFor.js';
import { SESSION_HEADER } from '../kt/store.js';
import { decideIdentity, type IdentityDecision } from '../auth/identity.js';
import { SubmissionConflictError, type KtHistoryStore } from '../kt/historyStore.js';
import { DbUnavailableError } from '../db/pool.js';
import { randomUUID } from 'node:crypto';

export interface KtDeps {
  client: KtClient;
  store: KtHistoryStore;
  /** AUTH.1 : identité de la requête (connecté → son étudiant ; démo ; 401). Défaut : pseudonyme d'en-tête. */
  identity?: (request: FastifyRequest) => Promise<IdentityDecision>;
  /** GET /api/kt/debug-prompt : désactivé en production */
  debug: boolean;
  /** KT.4b/KT.5 : noms français, cours et parcours (absent : noms du moteur, sans parcours) */
  catalogue?: CatalogueSource;
}

const kcBody = z.object({ kc: z.string().min(1).max(64) });
const answerBody = z.object({
  // CAT.2 — une compétence (kc) ou une question à 1 ou 2 compétences (kcs), jamais les deux.
  kc: z.string().min(1).max(64).optional(),
  kcs: z.array(z.string().min(1).max(64)).min(1).max(2).optional(),
  correct: z.union([z.boolean(), z.literal(0), z.literal(1)]),
  // Généré par le client pour chaque clic ; réutilisé pour un nouvel essai (jamais de doublon).
  submission_id: z.string().uuid().optional(),
  // CAT.2 — identifiant de l'exercice (question) ; absent pour une réponse hors exercice.
  exercise_id: z.string().min(1).max(128).optional(),
}).refine((v) => (v.kc !== undefined) !== (v.kcs !== undefined), { message: 'kc ou kcs (pas les deux)' });
const exampleBody = z.object({ id: z.string().min(1).max(64) });


/** Identité par défaut (comportement d'avant AUTH.1) : pseudonyme x-nexora-session, démo autorisée. */
export const headerIdentity = async (request: FastifyRequest): Promise<IdentityDecision> =>
  decideIdentity({ user: null, sessionHeader: request.headers[SESSION_HEADER], allowAnonymous: true });

function makeSessionOf(identity: (request: FastifyRequest) => Promise<IdentityDecision>) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<string | null> => {
    const d = await identity(request);
    if (!d.ok) {
      void reply.status(d.status).send({ error: d.error, code: d.code });
      return null;
    }
    return d.key;
  };
}

function invalid(reply: FastifyReply, message: string) {
  return reply.status(400).send({ error: message, code: 'VALIDATION_ERROR' });
}

export function ktRoutes(deps: KtDeps): FastifyPluginAsync {
  const { client, store } = deps;
  const catalogue = deps.catalogue;
  const sessionOf = makeSessionOf(deps.identity ?? headerIdentity);

  return async (fastify) => {
    // Toute erreur du service devient 503 ; le reste de l'application n'est pas affecté.
    // reason : "timeout" (service trop lent) ou "unreachable" (service arrêté ou en erreur).
    // DB.1 : base indisponible → 503 reason "db" (le chat, lui, continue sans bloc KT).
    const guard = async (reply: FastifyReply, fn: () => Promise<unknown>) => {
      try {
        return await fn();
      } catch (err) {
        if (err instanceof KtUnavailableError) {
          return reply.status(503).send({ error: 'service KT indisponible', code: 'KT_UNAVAILABLE', reason: err.reason });
        }
        if (err instanceof DbUnavailableError) {
          return reply.status(503).send({ error: 'base indisponible', code: 'DB_UNAVAILABLE', reason: 'db' });
        }
        if (err instanceof SubmissionConflictError) {
          return reply.status(409).send({ error: 'submission_id déjà utilisé', code: 'SUBMISSION_CONFLICT' });
        }
        throw err;
      }
    };

    fastify.get('/kt/skills', async (_request, reply) =>
      guard(reply, async () => {
        const meta = await client.meta();
        const index = (await catalogue?.index()) ?? null;
        // CAT.1 : jamais le champ « course » du moteur (chinois) ; cours en slug et en français.
        const skills = publicSkills(inScope(meta, index), index).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        return { skills, examples: meta.examples };
      }),
    );

    fastify.post('/kt/answer', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      const parsed = answerBody.safeParse(request.body);
      if (!parsed.success) return invalid(reply, 'réponse invalide : {kc ou kcs, correct}');
      const kcs = parsed.data.kcs ?? [parsed.data.kc!];
      const correct = parsed.data.correct === true || parsed.data.correct === 1;
      const submissionId = parsed.data.submission_id ?? randomUUID();
      return guard(reply, async () => {
        try {
          const result = await recordAnswer({ client, store, catalogue }, sid, {
            kcs,
            correct,
            submissionId,
            question: parsed.data.exercise_id ?? '',
          });
          return {
            created: result.created,
            worked: result.worked,
            gaps: result.gaps,
            candidate: { kc: result.candidate.kc, name: result.candidate.name, p: result.candidate.p },
          };
        } catch (err) {
          if (err instanceof UnknownSkillError) return invalid(reply, 'compétence inconnue');
          throw err;
        }
      });
    });

    fastify.post('/kt/predict', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      const parsed = kcBody.safeParse(request.body);
      if (!parsed.success) return invalid(reply, 'compétence manquante : {kc}');
      const { kc } = parsed.data;
      return guard(reply, async () => {
        const index = (await catalogue?.index()) ?? null;
        const skills = skillsById(await client.meta(), index);
        if (!skills.has(kc)) return invalid(reply, 'compétence inconnue');
        // Lecture seule : ne crée pas de session et n'ajoute aucune réponse.
        const st = await client.state(await store.history(sid), kc);
        return { kc, name: skills.get(kc)!.name, p: st.candidate ?? null };
      });
    });

    fastify.post('/kt/load-example', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      const parsed = exampleBody.safeParse(request.body);
      if (!parsed.success) return invalid(reply, 'exemple manquant : {id}');
      const { id } = parsed.data;
      return guard(reply, async () => {
        const meta = await client.meta();
        if (!meta.examples.some((e) => e.id === id)) return invalid(reply, 'exemple inconnu');
        const index = (await catalogue?.index()) ?? null;
        const skills = skillsById(meta, index);
        const ex = await client.example(id);
        const items: HistoryItem[] = ex.history
          .map((it) => ({
            question: String(it.question ?? ''),
            kcs: (it.kcs ?? []).filter((k) => skills.has(k)),
            correct: (it.correct ? 1 : 0) as 0 | 1,
          }))
          .filter((it) => it.kcs.length > 0);
        // Postgres : nettoie les réponses démo puis enregistre l'exemple (une transaction).
        const history = await store.loadExample(sid, items);
        if (history.length === 0) {
          await store.reset(sid);
          return emptyProfile();
        }
        const st = await client.state(history);
        const profile = analyse(history, st, [...skills.values()], analyseOptions(index));
        store.commit(sid, history, profile);
        return profile;
      });
    });

    fastify.post('/kt/reset', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      return guard(reply, async () => {
        await store.reset(sid);
        return emptyProfile();
      });
    });

    fastify.get('/kt/profile', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      return guard(reply, async (): Promise<KtProfile> => profileFor(sid, store, client, catalogue));
    });

    if (deps.debug) {
      fastify.get('/kt/debug-prompt', async (request, reply) => {
        const sid = await sessionOf(request, reply);
        if (!sid) return reply;
        const profile = store.profile(sid);
        return { block: buildPromptBlock(profile), profile };
      });
    }
  };
}
