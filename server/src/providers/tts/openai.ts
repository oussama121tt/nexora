import { TTSProvider, TTSResult } from './types.js';
import { config } from '../../config.js';

export const openaiTTSProvider: TTSProvider = {
  name: 'openai',
  async synthesize(text: string, voice?: string): Promise<TTSResult> {
    if (!config.OPENAI_API_KEY) {
      throw new Error('OpenAI API key not configured');
    }

    const voiceName = voice || config.OPENAI_TTS_VOICE || 'alloy';
    const model = config.OPENAI_TTS_MODEL || 'tts-1';
    const baseUrl = config.OPENAI_BASE_URL || 'https://api.openai.com/v1';

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`${baseUrl}/audio/speech`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.OPENAI_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          input: text,
          voice: voiceName,
          response_format: 'mp3',
          // §2C.24 — instruction de style/langue seulement si renseignée (modèles qui l'acceptent).
          ...(config.OPENAI_TTS_INSTRUCTIONS ? { instructions: config.OPENAI_TTS_INSTRUCTIONS } : {})
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenAI TTS error: ${response.status} ${errorText}`);
      }

      const audio = await response.arrayBuffer();

      return {
        audio,
        mime: 'audio/mpeg',
        durationMs: 0, // OpenAI doesn't provide duration
        timing: { type: 'none' }
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
};