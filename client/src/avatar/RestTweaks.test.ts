import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { eyeWideTarget, eyeWideApplied, approachLinear, elbowRestActive, BoneTweaks, applyStance, applyElbowFlex, EYEWIDE_REST, EYEWIDE_ACTIVE } from './RestTweaks';

describe('RestTweaks — yeux (§2C.15)', () => {
  it('0,2 au repos, 0,1 en parole ou geste, 0 au clignement complet', () => {
    expect(eyeWideTarget(true)).toBe(EYEWIDE_REST);
    expect(eyeWideTarget(false)).toBe(EYEWIDE_ACTIVE);
    expect(eyeWideApplied(0.2, 1)).toBe(0);
    expect(eyeWideApplied(0.2, 0.5)).toBeCloseTo(0.1, 12);
    expect(eyeWideApplied(0.2, 0)).toBe(0.2);
  });
});

describe('RestTweaks — vitesse bornée', () => {
  it('approachLinear ne dépasse jamais maxRate·delta ni la cible', () => {
    expect(approachLinear(0, 12, 18, 0.1)).toBeCloseTo(1.8, 12);
    expect(approachLinear(11, 12, 18, 0.1)).toBe(12);
    expect(approachLinear(12, 0, 18, 1 / 30)).toBeCloseTo(11.4, 12);
  });
});

describe('RestTweaks — coudes au repos seulement', () => {
  it('clip de repos sans geste, debout', () => {
    expect(elbowRestActive('idle-base', null, false)).toBe(true);
    expect(elbowRestActive('happy-idle', null, false)).toBe(true);
    expect(elbowRestActive('gesturing2', null, false)).toBe(false);
    expect(elbowRestActive('idle-base', 'nod', false)).toBe(false);
    expect(elbowRestActive('idle-base', null, true)).toBe(false);
    expect(elbowRestActive(null, null, false)).toBe(false);
  });
});

describe('RestTweaks — rotations posées puis retirées sans accumulation', () => {
  const bones: Record<string, THREE.Object3D> = {};
  const h = { getNormalizedBoneNode: (n: string) => (bones[n] ??= new THREE.Object3D()) };
  it('restore rend les quaternions exacts', () => {
    const t = new BoneTweaks();
    const before = Object.fromEntries(['leftUpperLeg', 'rightUpperLeg', 'leftFoot', 'rightFoot', 'leftLowerArm', 'rightLowerArm'].map((n) => [n, h.getNormalizedBoneNode(n).quaternion.clone()]));
    for (let i = 0; i < 5; i++) {
      t.restore();
      applyStance(t, h as never, 6);
      applyElbowFlex(t, h as never, 12);
    }
    expect(2 * THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.abs(bones.leftUpperLeg.quaternion.w))))).toBeCloseTo(6, 6);
    t.restore();
    for (const [n, q] of Object.entries(before)) expect(bones[n].quaternion.equals(q)).toBe(true);
  });
});
