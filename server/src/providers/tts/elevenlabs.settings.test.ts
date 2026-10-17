import { describe, expect, it } from 'vitest';
import { elevenLabsVoiceSettings } from './elevenlabs.js';

describe('réglages de voix ElevenLabs (§2C.26)', () => {
  it('défauts : vitesse 0,9, stabilité 0,6, similarité 0,75, style 0', () => {
    expect(elevenLabsVoiceSettings({ ELEVENLABS_SPEED: 0.9, ELEVENLABS_STABILITY: 0.6, ELEVENLABS_SIMILARITY: 0.75, ELEVENLABS_STYLE: 0 })).toEqual({
      stability: 0.6,
      similarity_boost: 0.75,
      style: 0,
      speed: 0.9,
    });
  });

  it('les valeurs configurées sont transmises telles quelles (pas de borne inventée côté code)', () => {
    const s = elevenLabsVoiceSettings({ ELEVENLABS_SPEED: 1.0, ELEVENLABS_STABILITY: 0.3, ELEVENLABS_SIMILARITY: 0.5, ELEVENLABS_STYLE: 0.2 });
    expect(s.speed).toBe(1.0);
    expect(s.stability).toBe(0.3);
    expect(s.similarity_boost).toBe(0.5);
    expect(s.style).toBe(0.2);
  });
});
