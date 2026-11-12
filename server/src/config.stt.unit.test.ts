// FIX.2 (A1) — fournisseur STT par défaut : valeur explicite prioritaire, sinon selon le LLM et la clé.
import { describe, it, expect } from 'vitest';
import { resolveSttProvider } from './config.js';

describe('resolveSttProvider', () => {
  it('valeur explicite prioritaire, quel que soit le reste', () => {
    expect(resolveSttProvider('mock', 'openai-compatible', true)).toBe('mock');
    expect(resolveSttProvider('web-speech', 'openai-compatible', true)).toBe('web-speech');
    expect(resolveSttProvider('whisper', 'mock', false)).toBe('whisper');
  });

  it('absente : openai-compatible si le LLM l\'est et que la clé est présente', () => {
    expect(resolveSttProvider(undefined, 'openai-compatible', true)).toBe('openai-compatible');
  });

  it('absente : web-speech si la clé manque', () => {
    expect(resolveSttProvider(undefined, 'openai-compatible', false)).toBe('web-speech');
  });

  it('absente : web-speech si le LLM n\'est pas openai-compatible', () => {
    expect(resolveSttProvider(undefined, 'mock', true)).toBe('web-speech');
    expect(resolveSttProvider(undefined, 'anthropic', true)).toBe('web-speech');
  });
});
