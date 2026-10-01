import { TTSProvider, TTSResult } from './types.js';

function generateWav(
  durationMs: number,
  sampleRate = 22050
): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = Math.floor((durationMs / 1000) * sampleRate);
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = numSamples * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  // RIFF header
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true); // file size - 8
  writeString(view, 8, 'WAVE');

  // fmt chunk
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // audio format (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // data chunk
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  // Generate audio data: sum of 3 sinusoids with amplitude envelope
  const f1 = 140; // Hz
  const f2 = 280; // Hz
  const f3 = 560; // Hz
  const syllabicRate = 4; // Hz - syllable-like modulation

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    // Syllabic envelope (4 Hz modulation)
    const envelope = 0.5 + 0.5 * Math.sin(2 * Math.PI * syllabicRate * t);
    // Fade in/out (20ms)
    const fadeIn = Math.min(1, t / 0.02);
    const fadeOut = Math.min(1, (durationMs / 1000 - t) / 0.02);
    const fade = Math.min(fadeIn, fadeOut);
    // Sum of sinusoids
    const sample =
      Math.sin(2 * Math.PI * f1 * t) +
      0.5 * Math.sin(2 * Math.PI * f2 * t) +
      0.25 * Math.sin(2 * Math.PI * f3 * t);
    // Apply envelope and fade, scale to 16-bit
    const value = Math.max(-1, Math.min(1, sample * envelope * fade * 0.3));
    view.setInt16(44 + i * 2, Math.round(value * 32767), true);
  }

  return buffer;
}

function writeString(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export const mockTTSProvider: TTSProvider = {
  name: 'mock',
  async synthesize(text: string, _voice?: string): Promise<TTSResult> {
    // Duration: at least 600ms, ~65ms per character
    const durationMs = Math.max(600, text.length * 65);
    const audio = generateWav(durationMs);

    return {
      audio,
      mime: 'audio/wav',
      durationMs,
      timing: { type: 'none' }
    };
  }
};