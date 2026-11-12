// CAT.2 — moteur d'exercices : POST /api/exercises/next, /hint, /submit.
// Le navigateur ne reçoit jamais la bonne réponse avant soumission (voir publicView.ts).
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { KtUnavailableError, type KtClient } from '../kt/ktClient.js';
import { SubmissionConflictError, type KtHistoryStore } from '../kt/historyStore.js';
import { applyCatalogue, type CatalogueSource } from '../kt/catalogue.js';
import { emptyProfile, type KtProfile } from '../kt/profile.js';
import { profileFor } from '../kt/profileFor.js';
import { recordAnswer } from '../kt/record.js';
import { DbUnavailableError } from '../db/pool.js';
import { decideIdentity, type IdentityDecision } from '../auth/identity.js';
import { SESSION_HEADER } from '../kt/store.js';
import { type Bank, type BankExercise, solutionOf } from '../exercises/bank.js';
import { choisirExercice } from '../exercises/choose.js';
import { gradeCode, gradeCompletion, gradeQcm, gradeSortie } from '../exercises/grade.js';
import { indiceDe, publicExercise } from '../exercises/publicView.js';

export interface ExercisesDeps {
  bank: Bank;
  client: KtClient;
  store: KtHistoryStore;
  catalogue?: CatalogueSource;
  /** Identité de la requête (même règle que /api/kt : connecté, démo, ou 401). */
  identity?: (request: FastifyRequest) => Promise<IdentityDecision>;
}

const nextBody = z.object({ previous: z.string().max(128).nullable().optional() });
const hintBody = z.object({ id: z.string().min(1).max(128), rang: z.number().int().min(0).max(10) });
const submitBody = z.object({
  id: z.string().min(1).max(128),
  submission_id: z.string().uuid(),
  reponse: z.object({
    choix: z.number().int().min(0).max(20).optional(),
    texte: z.string().max(2000).optional(),
    reussies: z.number().int().min(0).max(100).optional(),
    total: z.number().int().min(0).max(100).optional(),
  }),
});

const headerIdentity = async (request: FastifyRequest): Promise<IdentityDecision> =>
  decideIdentity({ user: null, sessionHeader: request.headers[SESSION_HEADER], allowAnonymous: true });

export function exercisesRoutes(deps: ExercisesDeps): FastifyPluginAsync {
  const { bank, client, store, catalogue } = deps;
  const identity = deps.identity ?? headerIdentity;

  const sessionOf = async (request: FastifyRequest, reply: FastifyReply): Promise<string | null> => {
    const d = await identity(request);
    if (!d.ok) {
      void reply.status(d.status).send({ error: d.error, code: d.code });
      return null;
    }
    return d.key;
  };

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

  /** Noms français des compétences (catalogue) ; à défaut, l'identifiant. */
  const nomsDe = async (): Promise<(id: string) => string> => {
    try {
      const meta = await client.meta();
      const index = (await catalogue?.index()) ?? null;
      const map = new Map(applyCatalogue(meta.skills, index).map((s) => [s.id, s.name]));
      return (id) => map.get(id) ?? id;
    } catch {
      return (id) => id;
    }
  };

  /** Profil de l'étudiant pour le choix ; KT indisponible : profil vide (aucune lacune connue). */
  const profilPour = async (sid: string): Promise<KtProfile> => {
    try {
      return await profileFor(sid, store, client, catalogue);
    } catch (err) {
      if (err instanceof KtUnavailableError) return emptyProfile();
      throw err;
    }
  };

  return async (fastify) => {
    fastify.post('/exercises/next', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      const parsed = nextBody.safeParse(request.body ?? {});
      if (!parsed.success) return reply.status(400).send({ error: 'requête invalide', code: 'VALIDATION_ERROR' });
      return guard(reply, async () => {
        const profile = await profilPour(sid);
        const noms = await nomsDe();
        const history = await store.history(sid);
        const choix = await choisirExercice({
          bank,
          lacunes: new Set(profile.gaps.map((g) => g.kc)),
          nonEvaluees: new Set(profile.unassessed.map((u) => u.kc)),
          precedent: parsed.data.previous ?? null,
          predire: async (ex: BankExercise) => {
            try {
              const st = await client.stateFor(history, ex.competences, ex.id);
              return st.candidate ?? null;
            } catch (err) {
              if (err instanceof KtUnavailableError) return null;
              throw err;
            }
          },
        });
        if (!choix) {
          return reply.status(404).send({ error: 'aucun exercice disponible pour ce parcours', code: 'AUCUN_EXERCICE' });
        }
        return {
          exercise: publicExercise(choix.exercise, noms),
          motif: choix.motif,
          skill: { id: choix.skill, name: noms(choix.skill) },
          p: choix.p === null ? null : Math.round(choix.p * 1000) / 1000,
        };
      });
    });

    fastify.post('/exercises/hint', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      const parsed = hintBody.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send({ error: 'indice invalide', code: 'VALIDATION_ERROR' });
      const ex = bank.byId.get(parsed.data.id);
      if (!ex) return reply.status(404).send({ error: 'exercice inconnu', code: 'UNKNOWN_EXERCISE' });
      const texte = indiceDe(ex, parsed.data.rang);
      if (texte === null) return reply.status(404).send({ error: 'pas d’indice à ce rang', code: 'NO_HINT' });
      return { texte, rang: parsed.data.rang, total: ex.indices.length };
    });

    fastify.post('/exercises/submit', async (request, reply) => {
      const sid = await sessionOf(request, reply);
      if (!sid) return reply;
      const parsed = submitBody.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send({ error: 'soumission invalide', code: 'VALIDATION_ERROR' });
      const ex = bank.byId.get(parsed.data.id);
      if (!ex) return reply.status(404).send({ error: 'exercice inconnu', code: 'UNKNOWN_EXERCISE' });
      const r = parsed.data.reponse;

      let juste: boolean;
      if (ex.type === 'qcm') {
        if (r.choix === undefined) return reply.status(400).send({ error: 'choix attendu', code: 'VALIDATION_ERROR' });
        juste = gradeQcm(ex, r.choix);
      } else if (ex.type === 'sortie') {
        if (r.texte === undefined) return reply.status(400).send({ error: 'réponse attendue', code: 'VALIDATION_ERROR' });
        juste = gradeSortie(ex, r.texte);
      } else if (ex.type === 'completer') {
        if (r.texte === undefined) return reply.status(400).send({ error: 'réponse attendue', code: 'VALIDATION_ERROR' });
        juste = gradeCompletion(ex, r.texte);
      } else {
        if (r.reussies === undefined || r.total === undefined) {
          return reply.status(400).send({ error: 'résultat des tests attendu', code: 'VALIDATION_ERROR' });
        }
        juste = gradeCode(ex, r.reussies, r.total);
      }

      return guard(reply, async () => {
        const result = await recordAnswer({ client, store, catalogue }, sid, {
          kcs: ex.competences,
          correct: juste,
          submissionId: parsed.data.submission_id ?? randomUUID(),
          question: ex.id,
        });
        const noms = await nomsDe();
        return {
          juste,
          // Après soumission seulement : la bonne réponse, la solution (code) et l'explication.
          bonne: bonneReponse(bank, ex),
          explication: ex.explication,
          competences: ex.competences.map((id) => ({ id, name: noms(id) })),
          lacunes: result.gaps.map((g) => ({ kc: g.kc, name: g.name, p: g.p })),
          created: result.created,
        };
      });
    });
  };
}

function bonneReponse(bank: Bank, ex: BankExercise): string | null {
  if (ex.type === 'qcm') return ex.bonne !== null ? (ex.choix?.[ex.bonne] ?? null) : null;
  if (ex.type === 'code') return solutionOf(bank, ex.id);
  return ex.reponses?.[0] ?? null;
}
