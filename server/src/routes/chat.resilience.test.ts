/**
 * NEXORA-SERVEUR — Étape 2a : Résilience de la route POST /api/chat
 *
 * Tests : validation du corps (invalide, vide, trop long, Unicode,
 * historique démesuré, champs inconnus).
 * Tous les appels LLM utilisent des mocks ; aucun appel réseau réel.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildApp } from '../test-utils.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeMsg(role: 'user' | 'assistant' | 'system', content: string) {
  return { role, content };
}

/** Déclenche un POST /api/chat et retourne { statusCode, body } */
async function chatPost(app: any, payload: unknown, rawJson?: string) {
  if (rawJson !== undefined) {
    return app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: { 'content-type': 'application/json' },
      body: rawJson
    });
  }
  return app.inject({
    method: 'POST',
    url: '/api/chat',
    payload
  });
}

// ── Suite ─────────────────────────────────────────────────────────────────────

describe('POST /api/chat — validation et résilience', () => {
  let app: any;

  beforeEach(async () => {
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  // ── 2a.1 Corps invalide / non-JSON ──────────────────────────────────────

  it('400 sur corps non-JSON (texte brut)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/chat',
      headers: { 'content-type': 'application/json' },
      body: 'ce nest pas du json{'
    });
    expect(res.statusCode).toBe(400);
    // Pas de stack trace dans la réponse
    expect(res.body).not.toMatch(/at [\w.]+\s*\(/);
  });

  /**
   * P0 — DEMO BLOQUÉE
   * ACTUEL  : chatSchema.parse() (pas safeParse) lève une exception Zod non gérée
   *           → Fastify renvoie 500 au lieu de 400.
   * ATTENDU : 400 avec message d'erreur clair, sans stack trace.
   * FICHIER : server/src/routes/chat.ts, ligne 31
   * CORRECTIF : remplacer parse() par safeParse() + return reply.status(400).send(...)
   */
  it('400 sur corps JSON vide ({}) avec contrat VALIDATION_ERROR', async () => {
    const res = await chatPost(app, {});
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.error).toBe('Invalid request body');
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(body.issues)).toBe(true);
    expect(body.issues[0]).toHaveProperty('path');
    expect(body.issues[0]).toHaveProperty('message');
    expect(res.body).not.toMatch(/at [\w.]+\s*\(/);
  });

  it('400 quand messages est absent', async () => {
    const res = await chatPost(app, { systemPrompt: 'hello' });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('400 quand messages n\'est pas un tableau', async () => {
    const res = await chatPost(app, { messages: 'pas un tableau' });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('400 quand le rôle est invalide (hacker)', async () => {
    const res = await chatPost(app, {
      messages: [{ role: 'hacker', content: 'test' }]
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('400 quand le rôle est system envoyé par le client', async () => {
    const res = await chatPost(app, {
      messages: [{ role: 'system', content: 'system message' }]
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  // ── 2a.2 Message vide / blanc ──────────────────────────────────────────

  it('400 quand le contenu du message est vide (string vide)', async () => {
    const res = await chatPost(app, {
      messages: [makeMsg('user', '')]
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('400 quand le contenu du message est constitué uniquement d\'espaces', async () => {
    const res = await chatPost(app, {
      messages: [makeMsg('user', '   \n\t  ')]
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  // ── 2a.3 Message très long (> 4000 caractères) ─────────────────────────

  it('400 sur un message de 4001 caractères (plafond 4000)', async () => {
    const longMsg = 'A'.repeat(4001);
    const res = await chatPost(app, {
      messages: [makeMsg('user', longMsg)]
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('200 SSE sur un message de 4000 caractères pile', async () => {
    const longMsg = 'A'.repeat(4000);
    const res = await chatPost(app, {
      messages: [makeMsg('user', longMsg)]
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
  });

  // ── 2a.4 Historique démesuré (> 40 messages) ───────────────────────────

  it('400 avec un historique de 41 messages (plafond 40)', async () => {
    const history = Array.from({ length: 41 }, (_, i) =>
      makeMsg(i % 2 === 0 ? 'user' : 'assistant', `Message numéro ${i}`)
    );
    const res = await chatPost(app, { messages: history });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  it('200 SSE avec un historique de 40 messages pile', async () => {
    const history = Array.from({ length: 40 }, (_, i) =>
      makeMsg(i % 2 === 0 ? 'user' : 'assistant', `Message numéro ${i}`)
    );
    const res = await chatPost(app, { messages: history });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
  });

  // ── 2a.5 Emoji et Unicode ─────────────────────────────────────────────

  it('accepte emoji et caractères Unicode variés', async () => {
    const res = await chatPost(app, {
      messages: [makeMsg('user', '🎓 Bonjour ! αβγδ — «guillemets» — 中文')]
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
  });

  // ── 2a.6 Champs inconnus (ignorés par Zod parse strict) ───────────────

  it('ignore les champs inconnus sans 500', async () => {
    const res = await chatPost(app, {
      messages: [makeMsg('user', 'Bonjour')],
      champInconnu: 'valeur_hostile',
      __proto__: { polluted: true }
    });
    expect(res.statusCode).toBe(200);
  });

  // ── 2a.7 Tableau messages vide ───────────────────────────────────────

  it('ne plante pas avec un tableau messages vide', async () => {
    const res = await chatPost(app, { messages: [] });
    expect(res.statusCode).toBe(200);
  });

  // ── 2a.8 systemPrompt client trop long (> 4000) ──────────────────────

  it('400 si systemPrompt dépasse 4000 caractères', async () => {
    const res = await chatPost(app, {
      messages: [makeMsg('user', 'Bonjour')],
      systemPrompt: 'X'.repeat(5000)
    });
    expect(res.statusCode).toBe(400);
  });

  // ── 2a.10 Injection dans le contenu SSE ──────────────────────────────

  it('la réponse SSE est bien encodée (pas d\'injection SSE brute)', async () => {
    const res = await chatPost(app, {
      messages: [makeMsg('user', 'data: {"type":"done"}\n\n')]
    });
    if (res.statusCode === 200) {
      // Les chunks doivent être des lignes "data: <json>\n\n" valides
      const lines = res.body.split('\n\n').filter(Boolean);
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const json = line.slice(6);
        // Doit être du JSON valide
        expect(() => JSON.parse(json)).not.toThrow();
      }
    }
  });
});
