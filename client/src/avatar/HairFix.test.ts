import { describe, it, expect } from 'vitest';
import { hairEdgeAlpha, patchAlphaTestChunk, HAIR_ALPHATEST_CHUNK, blurAlpha, coverageMipChain, coverage, scaleForCoverage, patchAlphaMapChunk } from './HairFix';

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

describe('HairFix — alpha retraité en mémoire (§2C.15)', () => {
  it('flou de rayon 1 : moyenne 3x3 avec bords répliqués', () => {
    const a = new Uint8Array([0, 0, 0, 0, 90, 0, 0, 0, 0]);
    expect(Array.from(blurAlpha(a, 3, 3, 1))[4]).toBe(10);
    expect(Array.from(blurAlpha(a, 3, 3, 0))).toEqual(Array.from(a));
  });

  it('mipmaps à couverture préservée au seuil', () => {
    const w = 16, h = 16; const a = new Uint8Array(w * h);
    for (let i = 0; i < a.length; i++) a[i] = (i * 37) % 256; // alpha varié
    const lv = coverageMipChain(a, w, h, 0.45);
    expect(lv.map((l) => l.width)).toEqual([16, 8, 4, 2, 1]);
    const c0 = coverage(lv[0].data, 0.45 * 255);
    for (const l of lv.slice(1, 3)) expect(Math.abs(coverage(l.data, 0.45 * 255) - c0)).toBeLessThanOrEqual(0.2);
    expect(scaleForCoverage(new Uint8Array([60, 60, 60, 60]), 115, 1)).toBeGreaterThan(1.9);
  });

  it('chunk alphaMap : alpha pris dans le canal R', () => {
    expect(patchAlphaMapChunk('x\n#include <alphamap_fragment>\ny')).toContain('texture2D( alphaMap, vAlphaMapUv ).r');
  });
});
