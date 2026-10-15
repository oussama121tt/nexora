import { describe, it, expect } from 'vitest';
import { hairEdgeAlpha, patchAlphaTestChunk, HAIR_ALPHATEST_CHUNK } from './HairFix';

describe('HairFix — remappage symétrique autour du seuil (§2C.14)', () => {
  it('0,5 au seuil, transition sur une dérivée écran de chaque côté', () => {
    expect(hairEdgeAlpha(0.45, 0.45, 0.1)).toBeCloseTo(0.5, 12);
    expect(hairEdgeAlpha(0.5, 0.45, 0.1)).toBeCloseTo(1.0, 12);
    expect(hairEdgeAlpha(0.4, 0.45, 0.1)).toBeCloseTo(0.0, 12);
    expect(hairEdgeAlpha(0.47, 0.45, 0.1)).toBeCloseTo(0.7, 12);
  });
  it('dérivée nulle : bord net sans division par zéro', () => {
    expect(hairEdgeAlpha(0.4501, 0.45, 0)).toBe(1);
    expect(hairEdgeAlpha(0.4499, 0.45, 0)).toBe(0);
  });
  it('remplace uniquement le chunk alphatest', () => {
    const src = 'a\n#include <alphatest_fragment>\nb';
    expect(patchAlphaTestChunk(src)).toBe(`a\n${HAIR_ALPHATEST_CHUNK}\nb`);
    expect(patchAlphaTestChunk('rien')).toBe('rien');
  });
});
