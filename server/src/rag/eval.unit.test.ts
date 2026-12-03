// RAG.1 — calibration d'un seuil : exactitude équilibrée, prudence à égalité.
import { describe, it, expect } from 'vitest';
import { calibrate } from './eval.js';

describe('RAG.1 — calibration', () => {
  it('sépare positifs et négatifs quand c’est possible', () => {
    expect(calibrate([0.8, 0.7, 0.75], [0.3, 0.4])).toMatchObject({ threshold: 0.7, tpr: 1, tnr: 1, from: 0.4, recommended: 0.55 });
  });
  it('chevauchement : meilleur compromis, le plus prudent à égalité', () => {
    const r = calibrate([0.6, 0.5], [0.55, 0.2])!;
    expect((r.tpr + r.tnr) / 2).toBe(0.75);
    expect(r.threshold).toBe(0.6);
    expect(r).toMatchObject({ from: 0.55, recommended: 0.575 }); // milieu entre le négatif le plus haut sous le seuil et le seuil
  });
  it('seuil recommandé : même classement que le seuil brut sur la calibration', () => {
    const pos = [0.71, 0.66, 0.9, 0.62]; const neg = [0.41, 0.58, 0.3];
    const r = calibrate(pos, neg)!;
    const cls = (t: number) => [pos.filter((s) => s >= t).length, neg.filter((s) => s < t).length];
    expect(cls(r.recommended)).toEqual(cls(r.threshold));
  });
  it('sans négatifs ou sans positifs : pas de seuil', () => {
    expect(calibrate([0.5], [])).toBeNull();
    expect(calibrate([], [0.5])).toBeNull();
  });
});
