import { describe, expect, it, vi } from 'vitest';
import { isLocalLlm, warmUp } from './warmup.js';
import { StageTimer } from './timing.js';

describe('PERF.2 — préchauffage', () => {
  it('ne préchauffe que un LLM local (jamais un service distant payant)', () => {
    expect(isLocalLlm('http://localhost:11434/v1')).toBe(true);
    expect(isLocalLlm('http://127.0.0.1:11434/v1')).toBe(true);
    expect(isLocalLlm('https://api.groq.com/openai/v1')).toBe(false);
    expect(isLocalLlm('pas une adresse')).toBe(false);
  });

  it('une étape en échec est journalisée sans bloquer les autres ni lever d’erreur', async () => {
    const log = vi.fn();
    const db = Object.assign(async () => { throw Object.assign(new Error('x'), { code: 'ECONNRESET' }); }, {});
    const rag = { preload: vi.fn(async () => ({ subjects: 2, vectors: 10 })), warmEmbedder: vi.fn(async () => undefined) };
    await expect(warmUp({ db: db as never, rag, llm: { baseUrl: 'https://api.groq.com/openai/v1', model: 'm', systemPrompt: 's' }, log })).resolves.toBeUndefined();
    const steps = log.mock.calls.map((c) => c[1]);
    expect(steps).toContainEqual(expect.objectContaining({ step: 'base', ok: false, code: 'ECONNRESET' }));
    expect(steps).toContainEqual(expect.objectContaining({ step: 'vecteurs', ok: true, subjects: 2, vectors: 10 }));
    expect(steps).toContainEqual(expect.objectContaining({ step: 'bge-m3', ok: true }));
    expect(steps.some((s) => s.step === 'llm')).toBe(false); // distant : pas d'appel
  });
});

describe('PERF.2 — chronomètre des étapes', () => {
  it('mesure chaque étape, même en parallèle, et produit un en-tête Server-Timing valide', async () => {
    const t = new StageTimer();
    await Promise.all([t.time('a', async () => 1), t.time('b é', async () => 2)]);
    t.add('a', 5);
    const h = t.header();
    expect(h).toMatch(/^a;dur=[\d.]+, b__;dur=[\d.]+$/);
    expect(t.toJSON().a).toBeGreaterThanOrEqual(5);
  });

  it('une étape en erreur est quand même mesurée et l’erreur remonte', async () => {
    const t = new StageTimer();
    await expect(t.time('x', async () => { throw new Error('boum'); })).rejects.toThrow('boum');
    expect(t.toJSON()).toHaveProperty('x');
  });
});
