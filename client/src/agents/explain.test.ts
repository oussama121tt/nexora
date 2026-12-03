import { describe, it, expect } from 'vitest';
import { explanationSourceText } from './explain.js';

describe('agent d’évaluation — origine de l’explication', () => {
  it('IA ou règles, dit clairement', () => {
    expect(explanationSourceText({ source: 'ia', model: 'qwen2.5:3b', text: 't', diagnosis: { category: 'x', competencies: [] } })).toMatch(/^Explication rédigée par l’IA \(qwen2\.5:3b\).*ne change pas la correction/);
    expect(explanationSourceText({ source: 'regles', model: null, text: 't', diagnosis: { category: 'x', competencies: [] } })).toBe('Explication fondée sur des règles (sans IA).');
  });
});
