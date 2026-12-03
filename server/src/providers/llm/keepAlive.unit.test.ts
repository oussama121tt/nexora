// PERF.2 — keep_alive : rien d'envoyé sans valeur (OLLAMA_KEEP_ALIVE s'applique), jamais vers un service distant.
import { describe, it, expect } from 'vitest';
import { isLocalLlm, keepAliveField } from './keepAlive.js';
import { envSchema } from '../../config.js';

describe('keepAliveField', () => {
  it('aucune valeur : rien d’envoyé (le réglage d’Ollama s’applique)', () => {
    expect(keepAliveField('http://localhost:11434/v1', undefined)).toEqual({});
  });
  it('Ollama local : -1 et secondes en nombre, durées en chaîne', () => {
    expect(keepAliveField('http://localhost:11434/v1', '-1')).toEqual({ keep_alive: -1 });
    expect(keepAliveField('http://127.0.0.1:11434', '300')).toEqual({ keep_alive: 300 });
    expect(keepAliveField('http://localhost:11434', '10m')).toEqual({ keep_alive: '10m' });
  });
  it('service distant : jamais envoyé', () => {
    expect(keepAliveField('https://api.openai.com/v1', '-1')).toEqual({});
    expect(isLocalLlm('https://api.groq.com/openai/v1')).toBe(false);
  });
  it('format validé dans la configuration', () => {
    for (const v of ['-1', '0', '300', '10m', '2h', '30s']) expect(envSchema.safeParse({ LLM_KEEP_ALIVE: v, RAG_EMBED_KEEP_ALIVE: v }).success).toBe(true);
    for (const v of ['toujours', '-5', '10 min']) expect(envSchema.safeParse({ LLM_KEEP_ALIVE: v }).success).toBe(false);
  });
});
