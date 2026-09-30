import { TTSProvider } from './types.js';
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

const ttsCache = new LRUCache<string, { audio: ArrayBuffer; mime: string; durationMs: number; timing: any }>(100);

function hashKey(text: string, voice: string | undefined, providerName: string): string {
  return `${providerName}:${voice || 'default'}:${text}`;
}

export async function synthesizeWithFallback(text: string, voice: string | undefined): Promise<any> {
  const providerName = config.TTS_PROVIDER || 'mock';
  const provider = providers[providerName];

  if (!provider) {
    throw new Error(`Unknown TTS provider: ${providerName}`);
  }

  const cacheKey = hashKey(text, voice, providerName);
  const cached = ttsCache.get(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);

  let result: any;
  let fallbackUsed = false;

  try {
    result = await provider.synthesize(text, voice);
  } catch (error) {
    if (providerName !== 'mock') {
      console.warn(`TTS provider ${providerName} failed, falling back to mock:`, error);
      fallbackUsed = true;
      result = await mockTTSProvider.synthesize(text, voice);
    } else {
      throw error;
    }
  } finally {
    clearTimeout(timeoutId);
  }

  const response = {
    ...result,
    fallback: fallbackUsed,
    cached: false
  };

  // Cache successful results
  if (!fallbackUsed || providerName === 'mock') {
    ttsCache.set(cacheKey, {
      audio: result.audio,
      mime: result.mime,
      durationMs: result.durationMs,
      timing: result.timing
    });
  }

  return response;
}