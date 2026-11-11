// ANIM.1 — une transition entre clips de repos produit toujours des poids intermédiaires.
import { describe, it, expect } from 'vitest';
import { REST_CROSSFADE_S, crossfadeWeights, isRestClip, restFadeDuration } from './restTransition.js';

describe('transitions de repos', () => {
  it('entre deux clips de repos différents : fondu de 1,2 s', () => {
    expect(restFadeDuration('idle-base', 'idle', 0.35)).toBe(REST_CROSSFADE_S);
    expect(restFadeDuration('idle', 'happy-idle', 0.35)).toBe(1.2);
  });

  it('hors repos ou même clip : durée par défaut', () => {
    expect(restFadeDuration('idle', 'idle', 0.35)).toBe(0.35);
    expect(restFadeDuration('idle', 'think', 0.35)).toBe(0.35);
    expect(restFadeDuration(null, 'idle', 0.35)).toBe(0.35);
    expect(isRestClip('think')).toBe(false);
  });

  it('pendant tout le fondu : poids intermédiaires (0 < poids < 1) et somme égale à 1', () => {
    const d = REST_CROSSFADE_S;
    for (let t = 0.01; t < d; t += 0.05) {
      const w = crossfadeWeights(t, d);
      expect(w.out).toBeGreaterThan(0);
      expect(w.out).toBeLessThan(1);
      expect(w.in).toBeGreaterThan(0);
      expect(w.in).toBeLessThan(1);
      expect(w.out + w.in).toBeCloseTo(1, 10);
    }
  });

  it('début et fin : clip sortant seul, puis clip entrant seul', () => {
    expect(crossfadeWeights(0, REST_CROSSFADE_S)).toEqual({ out: 1, in: 0 });
    expect(crossfadeWeights(REST_CROSSFADE_S, REST_CROSSFADE_S)).toEqual({ out: 0, in: 1 });
  });
});
