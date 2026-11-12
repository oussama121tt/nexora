// FIX.2b (point 3) — les points du tableau sont en mots (sans code) ; le code est uniquement dans la partie code:.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { MOCK_BOARD_RESPONSE, MOCK_MEASURE_RESPONSE } from './llm.js';

const here = dirname(fileURLToPath(import.meta.url));

function parts(response: string): { points: string[]; code: string[] } {
  const body = response.slice(response.indexOf('[board]') + 7, response.indexOf('[/board]'));
  const lines = body.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const codeAt = lines.indexOf('code:');
  const head = codeAt === -1 ? lines : lines.slice(0, codeAt);
  return {
    points: head.filter((l) => l.startsWith('- ')).map((l) => l.slice(2)),
    code: codeAt === -1 ? [] : lines.slice(codeAt + 1),
  };
}

describe('mock : points du tableau en mots', () => {
  for (const [name, response] of [['tableau', MOCK_BOARD_RESPONSE], ['mesure', MOCK_MEASURE_RESPONSE]] as const) {
    it(`${name} : aucun point ne contient de syntaxe de code, le code est dans code:`, () => {
      const { points, code } = parts(response);
      expect(points.length).toBeGreaterThan(0);
      expect(points.length).toBeLessThanOrEqual(4);
      for (const p of points) expect(p).not.toMatch(/[\[\]\(\)=\{\}`<>;]/);
      expect(code.length).toBeGreaterThan(0);
      expect(code.length).toBeLessThanOrEqual(6);
    });
  }
});

describe('prompt système : règle des points', () => {
  it('le prompt interdit le code dans les points et le réserve à code:', () => {
    const prompt = readFileSync(join(here, '..', '..', '..', 'prompts', 'system.fr.md'), 'utf8');
    expect(prompt).toMatch(/Le code va uniquement dans la partie code:, jamais dans un point/);
    expect(prompt).toMatch(/à partir de 0/);
  });
});
