// VOIX.1 — transcription des messages vocaux de l'étudiant : POST /api/stt.
// Corps binaire (audio/webm ou audio/ogg), 5 Mo au plus. Fournisseur OpenAI-compatible (Groq, même clé que le LLM)
// ou mock (tests). L'audio et le texte transcrit ne sont jamais écrits sur disque ni journalisés.
// La limite de 60 s est appliquée par l'enregistreur du client (le serveur ne décode pas l'audio).
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { allowAnonymous, sessionDeps } from '../kt/runtime.js';
import { identityOf } from '../auth/session.js';

export const STT_MAX_BYTES = 5 * 1024 * 1024;
export const STT_MAX_SECONDS = 60;
export const STT_RATE_WINDOW_MS = 60_000;
export const STT_RATE_MAX = 20;
export const STT_TIMEOUT_MS = 20_000;
/** Texte renvoyé par le fournisseur mock (tests et démonstration hors ligne). */
export const STT_MOCK_TEXT = 'Bonjour, je voudrais revoir les boucles for.';
export const STT_ALLOWED_TYPES = ['audio/webm', 'audio/ogg'] as const;
/** Vocabulaire de programmation envoyé au fournisseur (paramètre prompt) : améliore « for », « boucle », etc. */
export const STT_VOCABULARY = ['for', 'while', 'if', 'else', 'def', 'return', 'print', 'range', 'liste', 'dictionnaire', 'tuple', 'Python', 'fonction', 'variable', 'boucle', 'indice', 'classe', 'objet'];
export const STT_VOCABULARY_PROMPT = `Cours de programmation en français. Vocabulaire : ${STT_VOCABULARY.join(', ')}.`;

/** Type MIME nu (sans paramètres), en minuscules : « audio/webm;codecs=opus » → « audio/webm ». */
export function baseMimeType(contentType: string | undefined): string {
  return (contentType ?? '').split(';')[0].trim().toLowerCase();
}

/** Limite de débit par clé (session connectée, ou adresse en mode démo). Mémoire seule, sans journal. */
export class SttRateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** Retourne ok, ou le délai (secondes) avant le prochain essai. */
  check(key: string): { ok: true } | { ok: false; retryAfterSec: number } {
    const t = this.now();
    const recent = (this.hits.get(key) ?? []).filter((ts) => t - ts < this.windowMs);
    if (recent.length >= this.max) {
      const retryAfterSec = Math.ceil((recent[0] + this.windowMs - t) / 1000);
      this.hits.set(key, recent);
      return { ok: false, retryAfterSec: Math.max(1, retryAfterSec) };
    }
    recent.push(t);
    this.hits.set(key, recent);
    return { ok: true };
  }
}

/** Erreur du fournisseur : réponse 503 sans détail (jamais de corps d'erreur renvoyé au client). */
class SttUnavailableError extends Error {}

/** Transcription : fournisseur mock, ou endpoint audio/transcriptions du fournisseur OpenAI-compatible. */
/** Une requête de transcription ; withVocabulary : ajoute le paramètre prompt (vocabulaire de programmation). */
async function requestTranscription(audio: Buffer, mimeType: string, withVocabulary: boolean): Promise<Response> {
  const form = new FormData();
  const ext = mimeType === 'audio/ogg' ? 'ogg' : 'webm';
  form.append('file', new Blob([new Uint8Array(audio)], { type: mimeType }), `audio.${ext}`);
  form.append('model', config.STT_MODEL);
  form.append('language', 'fr');
  form.append('response_format', 'json');
  if (withVocabulary) form.append('prompt', STT_VOCABULARY_PROMPT);
  try {
    return await fetch(`${config.OPENAI_BASE_URL}/audio/transcriptions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(STT_TIMEOUT_MS),
    });
  } catch {
    throw new SttUnavailableError();
  }
}

export async function transcribe(audio: Buffer, mimeType: string): Promise<string> {
  if (config.STT_PROVIDER === 'mock') return STT_MOCK_TEXT;
  let res = await requestTranscription(audio, mimeType, true);
  // Repli : si le fournisseur refuse le paramètre prompt (400), on le retire et on refait la requête une fois.
  if (res.status === 400) res = await requestTranscription(audio, mimeType, false);
  if (!res.ok) throw new SttUnavailableError();
  const json = (await res.json().catch(() => null)) as { text?: unknown } | null;
  if (!json || typeof json.text !== 'string') throw new SttUnavailableError();
  return json.text.trim();
}

/** Fournisseur configuré ? (web-speech = pas de transcription serveur ; clé absente = non configuré.) */
export function sttConfigured(): boolean {
  if (config.STT_PROVIDER === 'mock') return true;
  if (config.STT_PROVIDER === 'openai-compatible' || config.STT_PROVIDER === 'whisper') return Boolean(config.OPENAI_API_KEY);
  return false;
}

const limiter = new SttRateLimiter(STT_RATE_MAX, STT_RATE_WINDOW_MS);

export const sttRoutes: FastifyPluginAsync = async (fastify) => {
  // Seuls les types audio acceptés sont lus ; la taille est bornée par Fastify (413 ensuite traduit).
  fastify.addContentTypeParser([...STT_ALLOWED_TYPES], { parseAs: 'buffer', bodyLimit: STT_MAX_BYTES }, (_request, body, done) => {
    done(null, body);
  });

  // Erreurs de Fastify (taille, type) traduites dans le format de l'API. Rien d'autre n'est journalisé ici.
  fastify.setErrorHandler((err, _request, reply) => {
    const code = (err as { code?: string }).code;
    if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.status(413).send({ error: 'Message vocal trop volumineux (5 Mo maximum).', code: 'FILE_TOO_LARGE' });
    }
    if (code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      return reply.status(415).send({ error: 'Type audio non accepté (webm ou ogg attendu).', code: 'UNSUPPORTED_MEDIA_TYPE' });
    }
    return reply.status(500).send({ error: 'Erreur serveur.', code: 'STT_ERROR' });
  });

  // FIX.2 — disponibilité seulement (aucun détail de configuration) ; mêmes règles d'accès que POST /stt.
  fastify.get('/stt/status', async (request: FastifyRequest, reply) => {
    const who = await identityOf(sessionDeps, request);
    if (!who.ok && !allowAnonymous) return reply.status(401).send({ error: 'connexion requise', code: 'UNAUTHENTICATED' });
    return reply.send({ available: sttConfigured() });
  });

  fastify.post('/stt', async (request: FastifyRequest, reply) => {
    const who = await identityOf(sessionDeps, request);
    if (!who.ok && !allowAnonymous) return reply.status(401).send({ error: 'connexion requise', code: 'UNAUTHENTICATED' });

    const mimeType = baseMimeType(request.headers['content-type']);
    if (!(STT_ALLOWED_TYPES as readonly string[]).includes(mimeType)) {
      return reply.status(415).send({ error: 'Type audio non accepté (webm ou ogg attendu).', code: 'UNSUPPORTED_MEDIA_TYPE' });
    }
    const audio = request.body as Buffer;
    if (!Buffer.isBuffer(audio) || audio.length === 0) {
      return reply.status(400).send({ error: 'Aucun audio reçu.', code: 'NO_AUDIO' });
    }

    const key = who.ok ? `u:${who.key}` : `ip:${request.ip}`;
    const rate = limiter.check(key);
    if (!rate.ok) {
      reply.header('Retry-After', String(rate.retryAfterSec));
      return reply.status(429).send({ error: 'Trop de messages vocaux. Réessayez dans quelques instants.', code: 'STT_RATE_LIMITED' });
    }

    if (!sttConfigured()) {
      return reply.status(503).send({
        error: 'Dictée serveur non configurée : utilisez la dictée du navigateur.',
        code: 'STT_NOT_CONFIGURED',
      });
    }

    try {
      const text = await transcribe(audio, mimeType);
      return reply.send({ text });
    } catch (err) {
      if (err instanceof SttUnavailableError) {
        return reply.status(503).send({ error: 'Transcription indisponible. Réessayez.', code: 'STT_UNAVAILABLE' });
      }
      return reply.status(500).send({ error: 'Erreur serveur.', code: 'STT_ERROR' });
    }
  });
};
