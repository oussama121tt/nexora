import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SpeechArmCap, SPEAK_ARM_MAX_DEG, SPEAK_ELBOW_MIN_FLEX_DEG, armExcessDeg, elbowDeficitDeg } from './SpeechArmCap.js';
import { BoneTweaks, TWEAK_MAX_SPEED_DEG_S } from './RestTweaks.js';

/** Squelette minimal : épaule -> coude -> main, bras horizontal et coude tendu (cas de la vidéo). */
function rig(horizontal: boolean) {
  const root = new THREE.Object3D();
  const up = new THREE.Object3D();
  const low = new THREE.Object3D();
  const hand = new THREE.Object3D();
  root.add(up);
  up.add(low);
  low.add(hand);
  up.position.set(0.2, 1.4, 0);
  if (horizontal) {
    low.position.set(0.3, 0, 0);
    hand.position.set(0.25, 0, 0);
  } else {
    low.position.set(0, -0.3, 0);
    hand.position.set(0, -0.25, 0);
  }
  root.updateMatrixWorld(true);
  const nodes: Record<string, THREE.Object3D> = { leftUpperArm: up, leftLowerArm: low, leftHand: hand };
  const h = { getNormalizedBoneNode: (name: string) => nodes[name] ?? null };
  return { root, up, low, hand, h: h as never };
}

function angles(r: ReturnType<typeof rig>) {
  r.root.updateMatrixWorld(true);
  const P = (o: THREE.Object3D) => o.getWorldPosition(new THREE.Vector3());
  const pu = P(r.up), pl = P(r.low), ph = P(r.hand);
  const arm = pl.clone().sub(pu).normalize();
  const fromDown = arm.angleTo(new THREE.Vector3(0, -1, 0)) * 180 / Math.PI;
  const a = pu.clone().sub(pl), b = ph.clone().sub(pl);
  const flex = (Math.PI - a.angleTo(b)) * 180 / Math.PI;
  return { fromDown, flex };
}

/** Un même correcteur et un même BoneTweaks par squelette : l'état (vitesse, excès) est conservé d'une phase à l'autre. */
function run(r: ReturnType<typeof rig> & { cap?: SpeechArmCap; t?: BoneTweaks }, frames: number, active: boolean, exempt = false) {
  r.cap ??= new SpeechArmCap();
  r.t ??= new BoneTweaks();
  const dt = 1 / 30;
  for (let i = 0; i < frames; i++) {
    r.t.restore();
    r.cap.apply(r.t, r.h, active, dt, exempt);
    r.root.updateMatrixWorld(true);
  }
  return angles(r);
}

describe('fonctions pures (§2C.26)', () => {
  it('excès au-delà de 50° seulement', () => {
    expect(armExcessDeg(40)).toBe(0);
    expect(armExcessDeg(SPEAK_ARM_MAX_DEG + 20)).toBeCloseTo(20, 9);
  });
  it('déficit de flexion du coude sous 20° seulement', () => {
    expect(elbowDeficitDeg(5)).toBeCloseTo(SPEAK_ELBOW_MIN_FLEX_DEG - 5, 9);
    expect(elbowDeficitDeg(30)).toBe(0);
  });
});

describe('SpeechArmCap — parole (§2C.26)', () => {
  it('un bras horizontal est ramené sous la limite de 50° pendant la parole', () => {
    const r = rig(true);
    expect(angles(r).fromDown).toBeGreaterThan(80);
    const after = run(r, 120, true);
    expect(after.fromDown).toBeLessThanOrEqual(SPEAK_ARM_MAX_DEG + 1.5);
  });

  it('le coude tendu reçoit au moins 20° de flexion pendant la parole', () => {
    const r = rig(false);
    expect(angles(r).flex).toBeLessThan(5);
    const after = run(r, 120, true);
    expect(after.flex).toBeGreaterThanOrEqual(SPEAK_ELBOW_MIN_FLEX_DEG - 0.5);
  });

  it('la correction avance à au plus 18°/s (vitesse ajoutée bornée)', () => {
    const r = rig(true);
    const one = run(r, 1, true);
    const start = 90;
    const step = start - one.fromDown;
    expect(step).toBeLessThanOrEqual(TWEAK_MAX_SPEED_DEG_S / 30 + 0.5);
  });

  it('hors parole, la correction retombe à zéro (le bras revient vers sa position)', () => {
    const r = rig(true);
    run(r, 120, true);
    expect(run(r, 1, true).fromDown).toBeLessThanOrEqual(SPEAK_ARM_MAX_DEG + 1.5);
    const back = run(r, 180, false);
    expect(back.fromDown).toBeGreaterThan(SPEAK_ARM_MAX_DEG + 20);
  });

  it('salut de la main exempté : le bras n’est pas plafonné, le coude reste fléchi', () => {
    const r = rig(true);
    const after = run(r, 120, true, true);
    expect(after.fromDown).toBeGreaterThan(80);
    const bent = rig(false);
    expect(run(bent, 120, true, true).flex).toBeGreaterThanOrEqual(SPEAK_ELBOW_MIN_FLEX_DEG - 0.5);
  });
});
