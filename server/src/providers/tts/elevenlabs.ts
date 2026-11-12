import { TTSProvider, TTSResult } from './types.js';
import { config } from '../../config.js';

/** §2C.26 — réglages voix envoyés à ElevenLabs (pur, testé). */
export function elevenLabsVoiceSettings(c: { ELEVENLABS_SPEED: number; ELEVENLABS_STABILITY: number; ELEVENLABS_SIMILARITY: number; ELEVENLABS_STYLE: number }) {
  return {
    stability: c.ELEVENLABS_STABILITY,
    similarity_boost: c.ELEVENLABS_SIMILARITY,
    style: c.ELEVENLABS_STYLE,
    speed: c.ELEVENLABS_SPEED,
  };
}

/**
 * TTS.2 — une entrée par requête ElevenLabs : durée, statut HTTP, nombre de caractères.
 * Jamais le texte, jamais la clé. status : code HTTP, 0 si aucune réponse (réseau, délai).
 */
export interface ElevenLabsRequestLog {
  durationMs: number;
  status: number;
  chars: number;
  ok: boolean;
}

let requestLogger: (entry: ElevenLabsRequestLog) => void = () => {};

/** Branche le journal (fastify.log dans l'application). Par défaut : silencieux (tests). */
export function setElevenLabsRequestLogger(fn: (entry: ElevenLabsRequestLog) => void): void {
  requestLogger = fn;
}

export const elevenlabsTTSProvider: TTSProvider = {
  name: 'elevenlabs',
  async synthesize(text: string, voice?: string): Promise<TTSResult> {
    if (!config.ELEVENLABS_API_KEY) {
      throw new Error('ElevenLabs API key not configured');
    }

    const voiceId = voice || config.ELEVENLABS_VOICE_ID;
    // §2C.24 — pas d'ID de voix : erreur explicite (la chaîne passe au niveau suivant).
    if (!voiceId) {
      throw new Error('ElevenLabs voice ID not configured');
    }
    const modelId = config.ELEVENLABS_MODEL || 'eleven_multilingual_v2';
    const url = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    const t0 = Date.now();
    let status = 0;
    let ok = false;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': config.ELEVENLABS_API_KEY!,
          'Content-Type': 'application/json',
          'Accept': 'audio/mpeg'
        },
        body: JSON.stringify({
          text,
          model_id: modelId,
          voice_settings: elevenLabsVoiceSettings(config)
        }),
        signal: controller.signal
      });
      status = response.status;

      if (!response.ok) {
        // Le corps d'erreur n'est pas journalisé (il peut reprendre le texte envoyé).
        await response.text().catch(() => '');
        throw new Error(`ElevenLabs error: ${response.status}`);
      }

      const contentType = response.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');

      if (isJson) {
        // Response with timestamps
        const data = await response.json();
        const audioBase64 = data.audio_base64;
        const alignment = data.alignment;

        // Convert base64 to ArrayBuffer
        const binary = atob(audioBase64);
        const audio = new ArrayBuffer(binary.length);
        const view = new Uint8Array(audio);
        for (let i = 0; i < binary.length; i++) {
          view[i] = binary.charCodeAt(i);
        }
        ok = true;

        return {
          audio,
          mime: 'audio/mpeg',
          durationMs: alignment.character_end_times_seconds[alignment.character_end_times_seconds.length - 1] * 1000,
          timing: {
            type: 'chars',
            characters: alignment.characters,
            startTimes: alignment.character_start_times_seconds.map((t: number) => t * 1000),
            endTimes: alignment.character_end_times_seconds.map((t: number) => t * 1000)
          }
        };
      } else {
        // Binary audio response (fallback)
        const audio = await response.arrayBuffer();
        ok = true;
        return {
          audio,
          mime: 'audio/mpeg',
          durationMs: 0, // Unknown without timestamps
          timing: { type: 'none' }
        };
      }
    } finally {
      clearTimeout(timeoutId);
      requestLogger({ durationMs: Date.now() - t0, status, chars: text.length, ok });
    }
  }
};

/** Forfait ElevenLabs : caractères utilisés et limite (aucune clé ni texte). */
export interface ElevenLabsQuota {
  available: boolean;
  characterCount?: number;
  characterLimit?: number;
  remaining?: number;
  /** Raison lisible si indisponible (« HTTP 401 », « délai dépassé », « non configuré »). */
  reason?: string;
}

/**
 * TTS.2 — caractères restants du forfait (route d'abonnement d'ElevenLabs, même clé).
 * Si la clé n'a pas la permission de lecture de l'abonnement, renvoie available:false avec le code HTTP.
 */
export async function fetchElevenLabsQuota(fetchImpl: typeof fetch = fetch, timeoutMs = 5000): Promise<ElevenLabsQuota> {
  if (!config.ELEVENLABS_API_KEY) return { available: false, reason: 'clé non configurée' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl('https://api.elevenlabs.io/v1/user/subscription', {
      headers: { 'xi-api-key': config.ELEVENLABS_API_KEY! },
      signal: controller.signal,
    });
    if (!res.ok) return { available: false, reason: `HTTP ${res.status}` };
    const data = (await res.json()) as { character_count?: unknown; character_limit?: unknown };
    if (typeof data.character_count !== 'number' || typeof data.character_limit !== 'number') {
      return { available: false, reason: 'réponse inattendue' };
    }
    return {
      available: true,
      characterCount: data.character_count,
      characterLimit: data.character_limit,
      remaining: Math.max(0, data.character_limit - data.character_count),
    };
  } catch (err) {
    const aborted = (err as Error).name === 'AbortError';
    return { available: false, reason: aborted ? 'délai dépassé' : 'injoignable' };
  } finally {
    clearTimeout(timer);
  }
}
