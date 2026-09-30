import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mockTTSProvider } from './mock.js';

describe('mockTTSProvider', () => {
  it('generates valid WAV with correct header', async () => {
    const result = await mockTTSProvider.synthesize('Hello', 'default');
    
    expect(result.audio).toBeInstanceOf(ArrayBuffer);
    expect(result.mime).toBe('audio/wav');
    expect(result.durationMs).toBeGreaterThan(0);
    expect(result.timing.type).toBe('none');
    expect(result.fallback).toBeUndefined();
    
    // Check WAV header (RIFF/WAVE)
    const view = new DataView(result.audio);
    const riff = String.fromCharCode(
      view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3)
    );
    expect(riff).toBe('RIFF');
    
    const wave = String.fromCharCode(
      view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11)
    );
    expect(wave).toBe('WAVE');
  });

  it('duration scales with text length', async () => {
    const short = await mockTTSProvider.synthesize('Hi', 'default');
    const long = await mockTTSProvider.synthesize('This is a much longer text that should produce a longer audio file', 'default');
    
    expect(long.durationMs).toBeGreaterThan(short.durationMs);
  });

  it('duration has minimum 600ms', async () => {
    const result = await mockTTSProvider.synthesize('A', 'default');
    expect(result.durationMs).toBeGreaterThanOrEqual(600);
  });

  it('audio data is non-silent', async () => {
    const result = await mockTTSProvider.synthesize('Test', 'default');
    const view = new DataView(result.audio);
    const dataView = new DataView(result.audio, 44); // Skip header
    
    let hasNonZero = false;
    for (let i = 0; i < Math.min(dataView.byteLength, 1000); i += 2) {
      if (dataView.getInt16(i, true) !== 0) {
        hasNonZero = true;
        break;
      }
    }
    expect(hasNonZero).toBe(true);
  });
});