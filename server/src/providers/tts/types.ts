export interface TTSResult {
  audio: ArrayBuffer;
  mime: string;
  durationMs: number;
  timing: {
    type: 'chars' | 'none';
    characters?: string[];
    startTimes?: number[];
    endTimes?: number[];
  };
  fallback?: boolean;
}

export interface TTSResponse extends TTSResult {
  provider: 'elevenlabs' | 'openai' | 'mock';
  fallback: boolean;
  fallbackReason?: string;
  cached: boolean;
}

export interface TTSProvider {
  name: string;
  synthesize(text: string, voice?: string): Promise<TTSResult>;
}