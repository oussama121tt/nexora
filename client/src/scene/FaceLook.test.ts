import { describe, it, expect } from 'vitest';
import { readLookParam, cutoffFalloff, faceLightRange, baseHappyTarget, approach, faceCompSettings } from './FaceLook';

describe('FaceLook — interrupteur ?look', () => {
  it('0 / 1 explicites, sinon défaut', () => {
    expect(readLookParam('?look=0', true)).toBe(false);
    expect(readLookParam('?debug=1&look=1', false)).toBe(true);
    expect(readLookParam('?look=x', true)).toBe(true);
    expect(readLookParam('', false)).toBe(false);
    expect(readLookParam(null, true)).toBe(true);
  });
});

describe('FaceLook — portée de la lumière d’appoint', () => {
  it('atténuation three.js (decay 0) : 1 à 0, 0 au-delà de la portée', () => {
    expect(cutoffFalloff(0, 3)).toBe(1);
    expect(cutoffFalloff(3, 3)).toBe(0);
    expect(cutoffFalloff(5, 3)).toBe(0);
    expect(cutoffFalloff(1.5, 3)).toBeCloseTo((1 - 1 / 16) ** 2, 12);
    expect(cutoffFalloff(2, 0)).toBe(1);
  });

  it('intensité compensée : valeur voulue au visage, nulle au fond', () => {
    const r = faceLightRange(2.2, 1.35, 2.4);
    expect(r.distance).toBeCloseTo(2.97, 9);
    expect(r.intensity * cutoffFalloff(2.2, r.distance)).toBeCloseTo(2.4, 9);
    expect(r.intensity * cutoffFalloff(5.3, r.distance)).toBe(0);
  });
});

describe('FaceLook — happy de base', () => {
  it('idle et écoute : base ; parole, réflexion, autre émotion : 0', () => {
    expect(baseHappyTarget('idle', false, 'neutral', 0.1)).toBe(0.1);
    expect(baseHappyTarget('listening', false, 'neutral', 0.1)).toBe(0.1);
    expect(baseHappyTarget('idle', true, 'neutral', 0.1)).toBe(0);
    expect(baseHappyTarget('speaking', false, 'neutral', 0.1)).toBe(0);
    expect(baseHappyTarget('thinking', false, 'neutral', 0.1)).toBe(0);
    expect(baseHappyTarget('idle', false, 'sad', 0.1)).toBe(0);
    expect(baseHappyTarget('idle', false, 'happy', 0.1)).toBe(0.1);
  });

  it('fondu exponentiel vers la cible', () => {
    expect(approach(0, 0.1, 0, 4)).toBe(0);
    expect(approach(0, 0.1, 10, 4)).toBeCloseTo(0.1, 9);
    const half = approach(0, 0.1, Math.LN2 / 4, 4);
    expect(half).toBeCloseTo(0.05, 9);
  });
});

describe('FaceLook — compensation du rendu direct (§2C.14)', () => {
  const C = { intensity: 2.4, directIntensity: 3.8, directWarmIntensity: 4.0, directAimOffsetY: 0.08, color: 0xfff2e6, warmColor: 0xfff0d8, directEyeBoost: 0.35 };
  it('sans compensation : réglages d’avant (legacy, ultra, facecomp=0)', () => {
    expect(faceCompSettings(false, true, C)).toEqual({ intensity: 2.4, aimOffsetY: 0, color: 0xfff2e6, eyeBoost: 0 });
  });
  it('direct : intensité, visée et yeux ; warm change couleur et intensité', () => {
    expect(faceCompSettings(true, false, C)).toEqual({ intensity: 3.8, aimOffsetY: 0.08, color: 0xfff2e6, eyeBoost: 0.35 });
    expect(faceCompSettings(true, true, C)).toEqual({ intensity: 4.0, aimOffsetY: 0.08, color: 0xfff0d8, eyeBoost: 0.35 });
  });
});
