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

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`ElevenLabs error: ${response.status} ${errorText}`);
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
        return {
          audio,
          mime: 'audio/mpeg',
          durationMs: 0, // Unknown without timestamps
          timing: { type: 'none' }
        };
      }
    } finally {
      clearTimeout(timeoutId);
    }
  }
};