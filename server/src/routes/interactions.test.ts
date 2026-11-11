// DB.1 — route POST /api/interactions : validation, idempotence (faux dépôt), conflits, 503. Sans base.
import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { DbUnavailableError } from '../db/pool.js';
import {
  interactionBody,
  interactionsRoutes,
  InvalidReferenceError,
  type InteractionRow,
  type InteractionsRepo,
  type ParsedInteraction,
  type RecordOutcome,
} from './interactions.js';

const SID = 'test-db1-session';
const SUB = '7f9c2d1e-4b8a-4c3e-9f2a-1d2e3f4a5b6c';
const OTHER_SUB = '0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e';

const validBody = { submission_id: SUB, skill_ids: ['1'], correct: true, source: 'quiz' };

/** Faux dépôt : même logique d'idempotence que Postgres, sans base. */
class FakeRepo implements InteractionsRepo {
  private rows = new Map<string, { owner: string; row: InteractionRow }>();
  private nextId = 1;
  calls = 0;

  async record(pseudonym: string, input: ParsedInteraction): Promise<RecordOutcome> {
    this.calls++;
    const prev = this.rows.get(input.submission_id);
    if (prev) {
      return prev.owner === pseudonym ? { created: false, row: prev.row } : { conflict: true };
    }
    const row: InteractionRow = {
      id: this.nextId++,
      submission_id: input.submission_id,
      question_id: input.question_id ?? null,
      skill_ids: input.skill_ids,
      correct: input.correct,
      attempts: input.attempts ?? null,
      response_time_ms: input.response_time_ms ?? null,
      hints: input.hints,
      source: input.source,
      created_at: new Date('2026-11-11T10:00:00Z'),
    };
    this.rows.set(input.submission_id, { owner: pseudonym, row });
    return { created: true, row };
  }
}

async function buildApp(repo: InteractionsRepo | null) {
  const app = Fastify();
  await app.register(interactionsRoutes({ repo }), { prefix: '/api' });
  return app;
}

const headers = { 'x-nexora-session': SID };

describe('schéma de /api/interactions', () => {
  it('accepte une réponse valide (hints par défaut 0)', () => {
    const parsed = interactionBody.parse(validBody);
    expect(parsed.hints).toBe(0);
  });

  it('refuse plus de 4 compétences, zéro compétence et les doublons', () => {
    expect(interactionBody.safeParse({ ...validBody, skill_ids: ['1', '2', '3', '4', '5'] }).success).toBe(false);
    expect(interactionBody.safeParse({ ...validBody, skill_ids: [] }).success).toBe(false);
    expect(interactionBody.safeParse({ ...validBody, skill_ids: ['1', '1'] }).success).toBe(false);
  });

  it('refuse une source inconnue, un submission_id non UUID et un temps négatif', () => {
    expect(interactionBody.safeParse({ ...validBody, source: 'kt-panel' }).success).toBe(false);
    expect(interactionBody.safeParse({ ...validBody, submission_id: 'pas-un-uuid' }).success).toBe(false);
    expect(interactionBody.safeParse({ ...validBody, response_time_ms: -1 }).success).toBe(false);
  });

  it('refuse les champs inconnus (aucune donnée personnelle acceptée par accident)', () => {
    expect(interactionBody.safeParse({ ...validBody, email: 'x@example.test' }).success).toBe(false);
  });
});

describe('POST /api/interactions', () => {
  it('201 à la première réponse, 200 avec la même ligne pour un submission_id déjà vu (pas de doublon)', async () => {
    const repo = new FakeRepo();
    const app = await buildApp(repo);
    const first = await app.inject({ method: 'POST', url: '/api/interactions', headers, payload: validBody });
    const again = await app.inject({ method: 'POST', url: '/api/interactions', headers, payload: validBody });
    expect(first.statusCode).toBe(201);
    expect(again.statusCode).toBe(200);
    expect(again.json().id).toBe(first.json().id);
    expect(repo.calls).toBe(2);
  });

  it('409 si le même submission_id appartient à un autre étudiant', async () => {
    const repo = new FakeRepo();
    const app = await buildApp(repo);
    await app.inject({ method: 'POST', url: '/api/interactions', headers, payload: validBody });
    const other = await app.inject({
      method: 'POST',
      url: '/api/interactions',
      headers: { 'x-nexora-session': 'test-db1-autre' },
      payload: validBody,
    });
    expect(other.statusCode).toBe(409);
    expect(other.json().code).toBe('SUBMISSION_CONFLICT');
    expect(other.body).not.toContain(SUB);
  });

  it('400 pour une compétence ou une question inconnue (erreur du dépôt)', async () => {
    const repo: InteractionsRepo = {
      record: async () => {
        throw new InvalidReferenceError('compétence inconnue');
      },
    };
    const app = await buildApp(repo);
    const res = await app.inject({ method: 'POST', url: '/api/interactions', headers, payload: validBody });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('compétence inconnue');
  });

  it('503 reason "db" quand la base est en erreur, sans détail', async () => {
    const repo: InteractionsRepo = {
      record: async () => {
        throw new DbUnavailableError();
      },
    };
    const app = await buildApp(repo);
    const res = await app.inject({ method: 'POST', url: '/api/interactions', headers, payload: validBody });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: 'DB_UNAVAILABLE', reason: 'db' });
    expect(res.body).not.toMatch(/postgres|neon|@|:\/\//i);
  });

  it('503 quand aucune base n’est configurée (KT_STORE=memory ou DATABASE_URL absente)', async () => {
    const app = await buildApp(null);
    const res = await app.inject({ method: 'POST', url: '/api/interactions', headers, payload: validBody });
    expect(res.statusCode).toBe(503);
    expect(res.json().reason).toBe('db');
  });

  it('400 pour un en-tête de session absent ou invalide, et pour un corps invalide', async () => {
    const app = await buildApp(new FakeRepo());
    const noSession = await app.inject({ method: 'POST', url: '/api/interactions', payload: validBody });
    expect(noSession.statusCode).toBe(400);
    expect(noSession.json().code).toBe('SESSION_INVALID');
    const badBody = await app.inject({ method: 'POST', url: '/api/interactions', headers, payload: { ...validBody, correct: 'oui' } });
    expect(badBody.statusCode).toBe(400);
    expect(badBody.json().code).toBe('VALIDATION_ERROR');
  });
});
