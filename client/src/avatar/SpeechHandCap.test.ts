import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SpeechHandCap, SPEAK_WRIST_FLEX_MAX_DEG, SPEAK_WRIST_DEV_MAX_DEG, SPEAK_FINGER_SPREAD_MAX_DEG, SPEAK_FINGER_FLEX_BAND_DEG, clampCorrectionDeg, signedAngleDeg } from './SpeechHandCap.js';
import { BoneTweaks } from './RestTweaks.js';

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const RAD = Math.PI / 180;

/**
 * Squelette minimal de bras gauche : avant-bras vertical, main pendante, quatre doigts (base -> phalange
 * intermédiaire) alignés sur -Y. Les doigts ont leur base à l'articulation (origine du bone) ; le pouce est absent.
 */
function rig() {
  const root = new THREE.Object3D();
  const low = new THREE.Object3D();
  const hand = new THREE.Object3D();
  root.add(low);
  low.add(hand);
  low.position.set(0, 1.2, 0);
  hand.position.set(0, -0.25, 0);
  const bases: Record<string, [number, number]> = { index: [-0.04, -0.09], middle: [0, -0.095], ring: [0.02, -0.09], little: [0.05, -0.085] };
  const nodes: Record<string, THREE.Object3D> = { leftLowerArm: low, leftHand: hand };
  const prox: Record<string, THREE.Object3D> = {};
  const inter: Record<string, THREE.Object3D> = {};
  for (const [f, [x, y]] of Object.entries(bases)) {
    const cap = f[0].toUpperCase() + f.slice(1);
    const p = new THREE.Object3D();
    const i = new THREE.Object3D();
    p.position.set(x, y, 0);
    i.position.set(0, -0.04, 0);
    hand.add(p);
    p.add(i);
    nodes[`left${cap}Proximal`] = p;
    nodes[`left${cap}Intermediate`] = i;
    prox[f] = p;
    inter[f] = i;
  }
  root.updateMatrixWorld(true);
  const h = { getNormalizedBoneNode: (name: string) => nodes[name] ?? null };
  return { root, low, hand, prox, inter, h: h as never };
}

const P = (o: THREE.Object3D) => { o.updateWorldMatrix(true, true); return o.getWorldPosition(new THREE.Vector3()); };

/** Angle de flexion du poignet (degrés, signé) dans le plan ⟂ à l'axe transversal, comme la correction. */
function wristFlex(r: ReturnType<typeof rig>): number {
  const f = P(r.hand).sub(P(r.low)).normalize();
  const d = P(r.prox.middle).sub(P(r.hand)).normalize();
  const plane = (v: THREE.Vector3) => v.clone().sub(X.clone().multiplyScalar(v.dot(X))).normalize();
  return signedAngleDeg(plane(f), plane(d), X);
}

/** Angle de déviation du poignet (degrés, signé) autour de la normale de paume (Z pour cette main). */
function wristDev(r: ReturnType<typeof rig>): number {
  const f = P(r.hand).sub(P(r.low)).normalize();
  const d = P(r.prox.middle).sub(P(r.hand)).normalize();
  const plane = (v: THREE.Vector3) => v.clone().sub(Z.clone().multiplyScalar(v.dot(Z))).normalize();
  return signedAngleDeg(plane(f), plane(d), Z);
}

/** Écart (degrés, signé) d'un doigt par rapport au majeur, autour de la normale de paume. */
function spread(r: ReturnType<typeof rig>, finger: string): number {
  const dir = (f: string) => {
    const v = P(r.inter[f]).sub(P(r.prox[f])).normalize();
    return v.clone().sub(Z.clone().multiplyScalar(v.dot(Z))).normalize();
  };
  return signedAngleDeg(dir('middle'), dir(finger), Z);
}

/** Flexion (degrés, signée) d'un doigt, autour de l'axe transversal, par rapport à la main. */
function bend(r: ReturnType<typeof rig>, finger: string): number {
  const hand = P(r.hand).sub(P(r.low)).normalize();
  const plane = (v: THREE.Vector3) => v.clone().sub(X.clone().multiplyScalar(v.dot(X))).normalize();
  const v = P(r.inter[finger]).sub(P(r.prox[finger])).normalize();
  return signedAngleDeg(plane(hand), plane(v), X);
}

/** Fait tourner la cap pendant `frames` images de 1/30 s, en restaurant les os à chaque image comme AvatarController. */
function run(r: ReturnType<typeof rig>, cap: SpeechHandCap, frames: number, active: boolean, exemptSpread = false, t = new BoneTweaks()) {
  for (let i = 0; i < frames; i++) {
    t.restore();
    cap.apply(t, r.h, active, 1 / 30, exemptSpread);
    r.root.updateMatrixWorld(true);
  }
}

describe('fonctions pures (§2C.27)', () => {
  it('correction nulle dans la plage, ramène à la limite au-delà', () => {
    expect(clampCorrectionDeg(10, 25)).toBe(0);
    expect(clampCorrectionDeg(40, 25)).toBeCloseTo(-15, 9);
    expect(clampCorrectionDeg(-40, 25)).toBeCloseTo(15, 9);
  });
  it('angle signé : positif autour de l axe dans le sens de la main droite', () => {
    const a = new THREE.Vector3(0, 1, 0);
    const b = new THREE.Vector3(-1, 0, 0);
    expect(signedAngleDeg(a, b, Z)).toBeCloseTo(90, 6);
    expect(signedAngleDeg(a, b, Z.clone().negate())).toBeCloseTo(-90, 6);
  });
  it('limites documentées', () => {
    expect(SPEAK_WRIST_FLEX_MAX_DEG).toBe(25);
    expect(SPEAK_WRIST_DEV_MAX_DEG).toBe(15);
    expect(SPEAK_FINGER_SPREAD_MAX_DEG * 2).toBe(12);
    expect(SPEAK_FINGER_FLEX_BAND_DEG).toBe(15);
  });
});

describe('poignet et doigts pendant la parole (§2C.27)', () => {
  it('poignet fléchi de 40° : ramené à 25° au plus, sans sur-correction', () => {
    const r = rig();
    r.hand.quaternion.setFromAxisAngle(X, 40 * RAD);
    r.root.updateMatrixWorld(true);
    expect(Math.abs(wristFlex(r))).toBeCloseTo(40, 0);
    run(r, new SpeechHandCap(), 150, true);
    expect(Math.abs(wristFlex(r))).toBeLessThanOrEqual(SPEAK_WRIST_FLEX_MAX_DEG + 0.5);
    expect(Math.abs(wristFlex(r))).toBeGreaterThan(SPEAK_WRIST_FLEX_MAX_DEG - 1);
  });

  it('déviation du poignet de 25° : ramenée à 15° au plus', () => {
    const r = rig();
    r.hand.quaternion.setFromAxisAngle(Z, 25 * RAD);
    r.root.updateMatrixWorld(true);
    run(r, new SpeechHandCap(), 150, true);
    expect(Math.abs(wristDev(r))).toBeLessThanOrEqual(SPEAK_WRIST_DEV_MAX_DEG + 0.5);
    expect(Math.abs(wristDev(r))).toBeGreaterThan(SPEAK_WRIST_DEV_MAX_DEG - 1);
  });

  it('écart d un doigt de 20° : ramené à 6° du majeur', () => {
    const r = rig();
    r.prox.index.quaternion.setFromAxisAngle(Z, 20 * RAD);
    r.root.updateMatrixWorld(true);
    run(r, new SpeechHandCap(), 150, true);
    expect(Math.abs(spread(r, 'index'))).toBeLessThanOrEqual(SPEAK_FINGER_SPREAD_MAX_DEG + 0.5);
  });

  it('salut de la main (hello-hand) : écart des doigts non corrigé', () => {
    const r = rig();
    r.prox.index.quaternion.setFromAxisAngle(Z, 20 * RAD);
    r.root.updateMatrixWorld(true);
    run(r, new SpeechHandCap(), 150, true, true);
    expect(Math.abs(spread(r, 'index'))).toBeGreaterThan(15);
  });

  it('flexion d un doigt de 40° : écart à la moyenne des autres ramené à ±15°', () => {
    const r = rig();
    r.prox.ring.quaternion.setFromAxisAngle(X, 40 * RAD);
    r.root.updateMatrixWorld(true);
    run(r, new SpeechHandCap(), 240, true);
    const bends = ['index', 'middle', 'ring', 'little'].map((f) => bend(r, f));
    const meanOthers = (bends[0] + bends[1] + bends[3]) / 3;
    expect(Math.abs(bends[2] - meanOthers)).toBeLessThanOrEqual(SPEAK_FINGER_FLEX_BAND_DEG + 1);
    expect(Math.abs(bends[2] - meanOthers)).toBeGreaterThan(SPEAK_FINGER_FLEX_BAND_DEG - 1);
  });

  it('hors parole : la correction retombe à zéro, le poignet revient à sa pose d origine', () => {
    const r = rig();
    const cap = new SpeechHandCap();
    const t = new BoneTweaks();
    r.hand.quaternion.setFromAxisAngle(X, 40 * RAD);
    r.root.updateMatrixWorld(true);
    run(r, cap, 150, true, false, t);
    expect(Math.abs(wristFlex(r))).toBeLessThanOrEqual(SPEAK_WRIST_FLEX_MAX_DEG + 0.5);
    run(r, cap, 150, false, false, t);
    expect(Math.abs(wristFlex(r))).toBeCloseTo(40, 0);
  });
});
