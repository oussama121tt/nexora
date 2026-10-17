import { TTSProvider, TTSResponse, TTSResult } from './types.js';
import { config } from '../../config.js';
import { mockTTSProvider } from './mock.js';
import { elevenlabsTTSProvider } from './elevenlabs.js';
import { openaiTTSProvider } from './openai.js';

const providers: Record<string, TTSProvider> = {
  mock: mockTTSProvider,
  elevenlabs: elevenlabsTTSProvider,
  openai: openaiTTSProvider
};

// Simple in-memory LRU cache
class LRUCache<K, V> {
  private map = new Map<K, V>();
  private maxSize: number;

  constructor(maxSize: number) {
    this.maxSize = maxSize;
  }

  get(key: K): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      // Move to end (most recently used)
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxSize) {
      // Remove least recently used (first entry)
      const firstKey = this.map.keys().next().value;
      if (firstKey !== undefined) {
        this.map.delete(firstKey);
      }
    }
    this.map.set(key, value);
  }

  has(key: K): boolean {
    return this.map.has(key);
  }
}

const ttsCache = new LRUCache<string, Pick<TTSResponse, 'audio' | 'mime' | 'durationMs' | 'timing' | 'provider' | 'fallback' | 'fallbackReason'>>(100);

function hashKey(text: string, voice: string | undefined, providerName: string): string {
  return `${providerName}:${voice || 'default'}:${text}`;
}

export async function synthesizeWithFallback(
  text: string,
  voice: string | undefined,
  providerMap: Record<string, TTSProvider> = providers,
  configuredProvider: 'elevenlabs' | 'openai' | 'mock' = config.TTS_PROVIDER,
  onProviderError?: (provider: string, details: ProviderErrorDetails) => void
): Promise<TTSResponse> {
  const availableProviders = { ...providers, ...providerMap };
  const providerName = configuredProvider || 'mock';
  const provider = availableProviders[providerName];

  if (!provider) {
    throw new Error(`Unknown TTS provider: ${providerName}`);
  }

  const cacheKey = hashKey(text, voice, providerName);
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return {
      ...cached,
      cached: true
    };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  let result: TTSResult;
  let fallbackUsed = providerName === 'mock';
  let fallbackReason = providerName === 'mock' ? 'Provider mock configuré' : undefined;

  try {
    result = await provider.synthesize(text, voice);
  } catch (error) {
    if (providerName !== 'mock') {
      const details = getProviderErrorDetails(error);
      onProviderError?.(providerName, details);
      fallbackReason = details.reason;
      fallbackUsed = true;
      result = await availableProviders.mock.synthesize(text, voice);
    } else {
      throw error;
    }
  } finally {
    clearTimeout(timeoutId);
  }

  const response = {
    ...result,
    provider: fallbackUsed ? 'mock' : providerName,
    fallback: fallbackUsed,
    fallbackReason,
    cached: false
  };

  // Cache successful results
  if (!fallbackUsed || providerName === 'mock') {
    ttsCache.set(cacheKey, {
      audio: result.audio,
      mime: result.mime,
      durationMs: result.durationMs,
      timing: result.timing,
      provider: response.provider,
      fallback: response.fallback,
      fallbackReason: response.fallbackReason
    });
  }

  return response;
}

export interface ProviderErrorDetails {
  status?: string;
  body: string;
  reason: string;
}

function getProviderErrorDetails(error: unknown): ProviderErrorDetails {
  const message = error instanceof Error ? error.message : String(error);
  const secrets = [config.OPENAI_API_KEY, config.ELEVENLABS_API_KEY].filter(Boolean) as string[];
  const masked = secrets.reduce((value, secret) => value.replaceAll(secret, '[redacted]'), message);
  const status = masked.match(/\b(?:HTTP\s*)?(\d{3})\b/i)?.[1];
  const body = masked.replace(/^.*?\b\d{3}\b\s*/, '').slice(0, 500);
  return {
    status,
    body,
    reason: status ? `Provider TTS en erreur HTTP ${status}` : 'Provider TTS indisponible'
  };
}

/**
 * §2C.24 — statut du fournisseur serveur pour la chaîne de voix du client. Ne renvoie
 * JAMAIS de clé : seulement des booléens (présence) et les noms non secrets (modèle, voix).
 * ready : fournisseur configuré, clé présente, et voix renseignée (ElevenLabs).
 */
export function getTTSStatus(): {
  configured: 'elevenlabs' | 'openai' | 'mock';
  provider: 'elevenlabs' | 'openai' | 'mock';
  hasKey: boolean;
  ready: boolean;
  model: string;
  voiceId: string;
  voice: string | null;
  piper: { pathSet: boolean; voiceSet: boolean; ready: false };
} {
  const configured = config.TTS_PROVIDER;
  const hasKey = configured === 'elevenlabs'
    ? Boolean(config.ELEVENLABS_API_KEY)
    : configured === 'openai'
      ? Boolean(config.OPENAI_API_KEY)
      : false;
  const model = configured === 'elevenlabs'
    ? config.ELEVENLABS_MODEL
    : configured === 'openai'
      ? config.OPENAI_TTS_MODEL
      : 'mock';
  const voiceId = configured === 'elevenlabs'
    ? config.ELEVENLABS_VOICE_ID
    : configured === 'openai'
      ? config.OPENAI_TTS_VOICE
      : 'mock';
  const ready = configured === 'elevenlabs'
    ? hasKey && Boolean(config.ELEVENLABS_VOICE_ID)
    : configured === 'openai'
      ? hasKey
      : false;
  return {
    configured,
    provider: configured,
    hasKey,
    ready,
    model,
    voiceId,
    voice: ready ? voiceId : null,
    // Piper : point d'accroche seulement (non implémenté, jamais prêt) ; booléens, pas de chemin.
    piper: { pathSet: Boolean(config.PIPER_PATH), voiceSet: Boolean(config.PIPER_VOICE), ready: false },
  };
}