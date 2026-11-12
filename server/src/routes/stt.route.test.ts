// VOIX.1 — route POST /api/stt : limites, types acceptés, erreurs claires, fournisseur mock et OpenAI-compatible.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { buildApp } from '../test-utils.js';
import { config } from '../config.js';
import { SttRateLimiter, STT_MAX_BYTES, STT_MOCK_TEXT, baseMimeType } from './stt.js';

// Identité simulée : ces tests vérifient la route, pas la base (latence Neon hors sujet).
vi.mock('../auth/session.js', async (orig) => ({
  ...(await orig<typeof import('../auth/session.js')>()),
  identityOf: async () => ({ ok: true, key: 'test-session' }),
}));

const AUDIO = Buffer.from('OggS-fake-audio-bytes-for-tests');

describe('SttRateLimiter', () => {
  it('laisse passer jusqu\'à max, puis refuse avec un délai', () => {
    let t = 0;
    const rl = new SttRateLimiter(3, 60_000, () => t);
    expect(rl.check('a')).toEqual({ ok: true });
    expect(rl.check('a')).toEqual({ ok: true });
    expect(rl.check('a')).toEqual({ ok: true });
    const refused = rl.check('a');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.retryAfterSec).toBe(60);
  });

  it('une clé ne consomme pas le quota d\'une autre', () => {
    const rl = new SttRateLimiter(1, 60_000, () => 0);
    expect(rl.check('a').ok).toBe(true);
    expect(rl.check('a').ok).toBe(false);
    expect(rl.check('b').ok).toBe(true);
  });

  it('la fenêtre glissante rend le quota après expiration', () => {
    let t = 0;
    const rl = new SttRateLimiter(1, 1000, () => t);
    expect(rl.check('a').ok).toBe(true);
    t = 500;
    expect(rl.check('a').ok).toBe(false);
    t = 1001;
    expect(rl.check('a').ok).toBe(true);
  });
});

describe('type MIME', () => {
  it('ignore les paramètres et la casse', () => {
    expect(baseMimeType('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(baseMimeType('Audio/OGG')).toBe('audio/ogg');
    expect(baseMimeType(undefined)).toBe('');
  });
});

describe('POST /api/stt', () => {
  let app: any;
  const saved = { provider: config.STT_PROVIDER, key: config.OPENAI_API_KEY };

  // Démarrage à froid (construction de l'application) hors du délai d'un test.
  beforeAll(async () => {
    const warm = await buildApp();
    await warm.close();
  }, 30_000);

  beforeEach(async () => {
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    (config as any).STT_PROVIDER = saved.provider;
    (config as any).OPENAI_API_KEY = saved.key;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('web-speech (défaut) : 503 explicite en JSON, sans trace', async () => {
    (config as any).STT_PROVIDER = 'web-speech';
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm' }, body: AUDIO });
    expect(res.statusCode).toBe(503);
    expect(res.headers['content-type']).toContain('application/json');
    const body = JSON.parse(res.body);
    expect(body.code).toBe('STT_NOT_CONFIGURED');
    expect(body.error).toMatch(/navigateur/);
    expect(res.body).not.toMatch(/at [\w.]+\s*\(/);
  });

  it('openai-compatible sans clé : 503 STT_NOT_CONFIGURED', async () => {
    (config as any).STT_PROVIDER = 'openai-compatible';
    (config as any).OPENAI_API_KEY = undefined;
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm' }, body: AUDIO });
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body).code).toBe('STT_NOT_CONFIGURED');
  });

  it('mock : audio webm accepté, texte renvoyé', async () => {
    (config as any).STT_PROVIDER = 'mock';
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm;codecs=opus' }, body: AUDIO });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ text: STT_MOCK_TEXT });
  });

  it('type non audio (JSON ou multipart) : 415 UNSUPPORTED_MEDIA_TYPE', async () => {
    (config as any).STT_PROVIDER = 'mock';
    const json = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'application/json' }, body: '{"a":1}' });
    expect(json.statusCode).toBe(415);
    expect(JSON.parse(json.body).code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const multipart = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'multipart/form-data; boundary=x' }, body: '--x--\r\n' });
    expect(multipart.statusCode).toBe(415);
  });

  it('plus de 5 Mo : 413 FILE_TOO_LARGE', async () => {
    (config as any).STT_PROVIDER = 'mock';
    const big = Buffer.alloc(STT_MAX_BYTES + 1, 1);
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/ogg' }, body: big });
    expect(res.statusCode).toBe(413);
    expect(JSON.parse(res.body).code).toBe('FILE_TOO_LARGE');
  });

  it('corps vide : 400 NO_AUDIO', async () => {
    (config as any).STT_PROVIDER = 'mock';
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/ogg' }, body: Buffer.alloc(0) });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).code).toBe('NO_AUDIO');
  });

  it('fournisseur OpenAI-compatible : envoie le fichier au bon endpoint, renvoie le texte', async () => {
    (config as any).STT_PROVIDER = 'openai-compatible';
    (config as any).OPENAI_API_KEY = 'cle-de-test';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: '  Bonjour  ' }), { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm' }, body: AUDIO });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ text: 'Bonjour' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith('/audio/transcriptions')).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer cle-de-test');
  });

  it('erreur du fournisseur : 503 STT_UNAVAILABLE, sans renvoyer son corps ni la clé', async () => {
    (config as any).STT_PROVIDER = 'openai-compatible';
    (config as any).OPENAI_API_KEY = 'cle-de-test';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('secret upstream detail cle-de-test', { status: 500 })));
    const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm' }, body: AUDIO });
    expect(res.statusCode).toBe(503);
    const body = JSON.parse(res.body);
    expect(body.code).toBe('STT_UNAVAILABLE');
    expect(res.body).not.toMatch(/cle-de-test|upstream/);
  });

  it('débit : au-delà du quota par session, 429 avec Retry-After', async () => {
    (config as any).STT_PROVIDER = 'mock';
    let refused: any = null;
    for (let i = 0; i < 25 && !refused; i++) {
      const res = await app.inject({ method: 'POST', url: '/api/stt', headers: { 'content-type': 'audio/webm' }, body: AUDIO });
      if (res.statusCode === 429) refused = res;
    }
    expect(refused).not.toBeNull();
    expect(JSON.parse(refused.body).code).toBe('STT_RATE_LIMITED');
    expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
  });
});

describe('GET /api/stt/status', () => {
  let app: any;
  const saved = { provider: config.STT_PROVIDER, key: config.OPENAI_API_KEY };
  beforeEach(async () => { app = await buildApp(); });
  afterEach(async () => {
    await app.close();
    (config as any).STT_PROVIDER = saved.provider;
    (config as any).OPENAI_API_KEY = saved.key;
  });

  it('disponible seulement si le fournisseur est prêt, sans autre détail', async () => {
    (config as any).STT_PROVIDER = 'web-speech';
    let res = await app.inject({ method: 'GET', url: '/api/stt/status' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ available: false });

    (config as any).STT_PROVIDER = 'mock';
    res = await app.inject({ method: 'GET', url: '/api/stt/status' });
    expect(JSON.parse(res.body)).toEqual({ available: true });

    (config as any).STT_PROVIDER = 'openai-compatible';
    (config as any).OPENAI_API_KEY = undefined;
    res = await app.inject({ method: 'GET', url: '/api/stt/status' });
    expect(JSON.parse(res.body)).toEqual({ available: false });
    expect(res.body).not.toMatch(/model|base|url|key/i);
  });
});
