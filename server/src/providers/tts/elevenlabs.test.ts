import { describe, it, expect, afterEach } from 'vitest';
import { config } from '../../config.js';
import { elevenlabsTTSProvider, fetchElevenLabsQuota, setElevenLabsRequestLogger, type ElevenLabsRequestLog } from './elevenlabs.js';

const cfg = config as unknown as Record<string, unknown>;
const saved = { key: cfg.ELEVENLABS_API_KEY, voice: cfg.ELEVENLABS_VOICE_ID };

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

afterEach(() => {
  cfg.ELEVENLABS_API_KEY = saved.key;
  cfg.ELEVENLABS_VOICE_ID = saved.voice;
  setElevenLabsRequestLogger(() => {});
  delete (globalThis as { fetch?: unknown }).fetch;
});

describe('fetchElevenLabsQuota (TTS.2)', () => {
  it('renvoie les caractères utilisés, la limite et le restant', async () => {
    cfg.ELEVENLABS_API_KEY = 'cle-de-test';
    const quota = await fetchElevenLabsQuota(async () => jsonResponse(200, { character_count: 250, character_limit: 1000 }));
    expect(quota).toEqual({ available: true, characterCount: 250, characterLimit: 1000, remaining: 750 });
  });

  it('une clé sans permission de lecture de l’abonnement : indisponible avec le code HTTP seulement', async () => {
    cfg.ELEVENLABS_API_KEY = 'cle-de-test';
    const quota = await fetchElevenLabsQuota(async () => new Response('{"detail":"missing_permissions"}', { status: 401 }));
    expect(quota).toEqual({ available: false, reason: 'HTTP 401' });
    expect(JSON.stringify(quota)).not.toContain('cle-de-test');
  });

  it('sans clé configurée : aucun appel réseau', async () => {
    cfg.ELEVENLABS_API_KEY = undefined;
    let called = false;
    const quota = await fetchElevenLabsQuota(async () => { called = true; return jsonResponse(200, {}); });
    expect(called).toBe(false);
    expect(quota.available).toBe(false);
  });
});

describe('journal des requêtes ElevenLabs (TTS.2)', () => {
  it('une entrée par requête : statut, durée et nombre de caractères, jamais le texte', async () => {
    cfg.ELEVENLABS_API_KEY = 'cle-de-test';
    cfg.ELEVENLABS_VOICE_ID = 'voix-de-test';
    const entries: ElevenLabsRequestLog[] = [];
    setElevenLabsRequestLogger((e) => entries.push(e));
    globalThis.fetch = (async () => new Response('erreur', { status: 429 })) as typeof fetch;

    const texte = 'Phrase secrète de l’étudiant';
    await expect(elevenlabsTTSProvider.synthesize(texte)).rejects.toThrow('ElevenLabs error: 429');

    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ status: 429, chars: texte.length, ok: false });
    expect(entries[0].durationMs).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(entries)).not.toContain('secrète');
  });
});
