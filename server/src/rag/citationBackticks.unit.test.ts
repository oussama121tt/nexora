// SYNC.4 — `[source:N]` entre accents graves (qwen2.5:7b) : référence retenue, accents retirés du texte.
import { describe, it, expect } from 'vitest';
import { CitationFilter } from './tutor.js';

function run(chunks: string[], max = 3): { text: string; cited: number[] } {
  const f = new CitationFilter(max);
  const text = chunks.map((c) => f.push(c)).join('') + f.flush();
  return { text, cited: [...f.cited].sort() };
}

describe('CitationFilter : références entre accents graves', () => {
  it('un seul morceau', () => {
    const r = run(['Une clé primaire identifie. `[source:1]` Fin `[source:2]`']);
    expect(r.text).toBe('Une clé primaire identifie. Fin');
    expect(r.cited).toEqual([1, 2]);
  });

  it('flux découpé : accent ouvrant, référence et accent fermant dans des morceaux différents', () => {
    const r = run(['Phrase. `', '[sour', 'ce:1]', '`', ' Suite.']);
    expect(r.text).toBe('Phrase. Suite.');
    expect(r.cited).toEqual([1]);
  });

  it('code entre accents graves conservé', () => {
    expect(run(['La clé `id` reste. [source:1]']).text).toBe('La clé `id` reste.');
    expect(run(['Voir `', 'id` ici.']).text).toBe('Voir `id` ici.');
  });

  it('référence sans accents : comportement inchangé', () => {
    const r = run(['Phrase. [source:3]']);
    expect(r.text).toBe('Phrase.');
    expect(r.cited).toEqual([3]);
  });
});
