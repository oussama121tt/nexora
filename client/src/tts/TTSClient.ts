export interface TTSResponse {
  audio: ArrayBuffer;
  mime: string;
  timing?: {
    characters: Array<{ char: string; start: number; end: number }>;
    visemes: Array<{ viseme: string; start: number; end: number }>;
  };
}

export class TTSClient {
  private baseUrl: string;
  private cache: Map<string, TTSResponse> = new Map();
  private maxCacheSize = 50;

  constructor(baseUrl: string = '/api') {
    this.baseUrl = baseUrl;
  }

  async synthesize(text: string, voice: string = 'default'): Promise<TTSResponse> {
    const cacheKey = `${text}|${voice}`;
    
    if (this.cache.has(cacheKey)) {
      return this.cache.get(cacheKey)!;
    }

    const response = await fetch(`${this.baseUrl}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice })
    });

    if (!response.ok) {
      throw new Error(`TTS request failed: ${response.status}`);
    }

    const data = await response.json();
    
    // Convert base64 to ArrayBuffer if needed
    let audioBuffer: ArrayBuffer;
    if (typeof data.audio === 'string') {
      const binary = atob(data.audio);
      audioBuffer = new ArrayBuffer(binary.length);
      const view = new Uint8Array(audioBuffer);
      for (let i = 0; i < binary.length; i++) {
        view[i] = binary.charCodeAt(i);
      }
    } else {
      audioBuffer = data.audio;
    }

    const result: TTSResponse = {
      audio: audioBuffer,
      mime: data.mime || 'audio/mpeg',
      timing: data.timing
    };

    // Add to cache
    if (this.cache.size >= this.maxCacheSize) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(cacheKey, result);

    return result;
  }

  clearCache(): void {
    this.cache.clear();
  }
}