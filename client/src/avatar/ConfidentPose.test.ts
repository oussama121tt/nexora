import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { ConfidentPose, CONFIDENT, CONFIDENT_WEIGHT_RATE, confidentWeightStep, interiorAngleDeg, signedAngleAboutDeg } from './ConfidentPose';
import { BoneTweaks, TWEAK_MAX_SPEED_DEG_S } from './RestTweaks';

/** Squelette minimal (os normalisés alignés sur le modèle au repos, comme le rig VRM). */
function rig() {
  const bones: Record<string, THREE.Object3D> = {};
  const add = (name: string, parent: THREE.Object3D, pos: [number, number, number]) => {
    const o = new THREE.Object3D(); o.name = name; o.position.set(...pos); parent.add(o); bones[name] = o; return o;
  };
  const root = new THREE.Object3D();
  const hips = add('hips', root, [0, 0.95, 0]);
  const spine = add('spine', hips, [0, 0.1, 0]);
  const chest = add('chest', spine, [0, 0.12, 0]);
  const uc = add('upperChest', chest, [0, 0.12, 0]);
  const neck = add('neck', uc, [0, 0.14, 0]);
  add('head', neck, [0, 0.1, 0]);
  for (const [s, x] of [['left', 1], ['right', -1]] as const) {
    const sh = add(`${s}Shoulder`, uc, [x * 0.03, 0.1, 0]);
    const arm = add(`${s}UpperArm`, sh, [x * 0.12, 0, 0]);
    arm.rotation.z = -x * 1.3; // bras le long du corps
    const fore = add(`${s}LowerArm`, arm, [x * 0.26, 0, 0]);
    const hand = add(`${s}Hand`, fore, [x * 0.24, 0, 0]);
    ['Index', 'Middle', 'Ring', 'Little'].forEach((f, k) => {
      const p = add(`${s}${f}Proximal`, hand, [x * 0.08, 0, 0.02 - k * 0.013]);
      p.rotation.z = -x * 0.5; // MCP fléchie (≈ 29°)
      const i = add(`${s}${f}Intermediate`, p, [x * 0.04, 0, 0]);
      add(`${s}${f}Distal`, i, [x * 0.025, 0, 0]);
    });
    const ul = add(`${s}UpperLeg`, hips, [x * 0.09, -0.05, 0]);
    const ll = add(`${s}LowerLeg`, ul, [0, -0.43, 0]);
    ll.rotation.x = 0.14; // genou légèrement fléchi (8°)
    const foot = add(`${s}Foot`, ll, [0, -0.42, 0]);
    foot.rotation.x = -0.14;
    add(`${s}Toes`, foot, [0, -0.05, 0.12]);
  }
  root.updateMatrixWorld(true);
  return { root, bones, h: { getNormalizedBoneNode: (n: string) => bones[n] ?? null } };
}

const wpos = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); return o.getWorldPosition(new THREE.Vector3()); };

describe('ConfidentPose — fonctions pures (§2C.17)', () => {
  it('poids : 0 -> 1 à vitesse bornée (poids × amplitude <= 18°/s)', () => {
    let w = 0; let steps = 0;
    while (w < 1 && steps < 1000) { const n = confidentWeightStep(w, true, 1 / 30); expect((n - w) * 30 * CONFIDENT.maxDeg).toBeLessThanOrEqual(TWEAK_MAX_SPEED_DEG_S + 1e-9); w = n; steps++; }
    expect(w).toBe(1);
    expect(CONFIDENT_WEIGHT_RATE * CONFIDENT.maxDeg).toBeCloseTo(TWEAK_MAX_SPEED_DEG_S, 9);
    expect(confidentWeightStep(1, false, 0.1)).toBeCloseTo(1 - CONFIDENT_WEIGHT_RATE * 0.1, 9);
  });

  it('loi des cosinus : jambe tendue 180°, cible hors d’atteinte bornée', () => {
    expect(interiorAngleDeg(0.43, 0.42, 0.85)).toBeCloseTo(180, 4);
    expect(interiorAngleDeg(0.43, 0.42, 0.9)).toBe(180);
    expect(interiorAngleDeg(1, 1, Math.SQRT2)).toBeCloseTo(90, 6);
  });

  it('angle signé autour d’un axe', () => {
    const z = new THREE.Vector3(0, 0, 1);
    expect(signedAngleAboutDeg(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), z)).toBeCloseTo(90, 6);
    expect(signedAngleAboutDeg(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0), z)).toBeCloseTo(-90, 6);
  });
});

describe('BoneTweaks — rotations monde et restauration en ordre inverse (§2C.17)', () => {
  it('un os retouché plusieurs fois retrouve sa valeur exacte ; position restaurée', () => {
    const { bones, h } = rig();
    const t = new BoneTweaks();
    const q0 = bones.spine.quaternion.clone(); const p0 = bones.hips.position.clone();
    t.rotateWorld(bones.spine, new THREE.Vector3(0, 0, 1), 3);
    t.rotate(h as never, 'spine', new THREE.Vector3(0, 1, 0), 10);
    t.rotateWorld(bones.spine, new THREE.Vector3(1, 0, 0), -2);
    t.translateWorld(bones.hips, new THREE.Vector3(0.01, -0.02, 0));
    expect(bones.spine.quaternion.equals(q0)).toBe(false);
    t.restore();
    expect(bones.spine.quaternion.equals(q0)).toBe(true);
    expect(bones.hips.position.equals(p0)).toBe(true);
  });
});

describe('ConfidentPose — application sur un squelette (§2C.17)', () => {
  it('pieds immobiles (IK), bassin incliné, épaules reculées, tout retiré par restore', () => {
    const { root, bones, h } = rig();
    const before = Object.fromEntries(Object.entries(bones).map(([n, o]) => [n, o.quaternion.clone()]));
    const fl0 = wpos(bones.leftFoot), fr0 = wpos(bones.rightFoot), sh0 = wpos(bones.leftUpperArm);
    const fq0 = bones.rightFoot.getWorldQuaternion(new THREE.Quaternion());
    const pose = new ConfidentPose(1); const t = new BoneTweaks();
    // plusieurs images : la flexion du genou (lissée) atteint sa valeur
    for (let i = 0; i < 60; i++) { t.restore(); pose.apply(t, h as never, true, 1 / 30); }
    root.updateMatrixWorld(true);
    expect(wpos(bones.leftFoot).distanceTo(fl0)).toBeLessThan(0.002);
    expect(wpos(bones.rightFoot).distanceTo(fr0)).toBeLessThan(0.002);
    expect(2 * THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.abs(bones.rightFoot.getWorldQuaternion(new THREE.Quaternion()).dot(fq0)))))).toBeLessThan(0.5);
    const hl = wpos(bones.leftUpperLeg), hr = wpos(bones.rightUpperLeg);
    expect(THREE.MathUtils.radToDeg(Math.atan2(hl.y - hr.y, hl.x - hr.x))).toBeCloseTo(CONFIDENT.pelvisRollDeg, 1);
    expect(wpos(bones.leftUpperArm).z).toBeLessThan(sh0.z - 0.005); // épaule reculée
    t.restore();
    for (const [n, q] of Object.entries(before)) expect(bones[n].quaternion.equals(q)).toBe(true);
  });

  it('poids nul : aucune retouche une fois les états revenus à 0', () => {
    const { bones, h } = rig();
    const before = Object.fromEntries(Object.entries(bones).map(([n, o]) => [n, o.quaternion.clone()]));
    const pose = new ConfidentPose(0); const t = new BoneTweaks();
    pose.apply(t, h as never, false, 1 / 30);
    for (const [n, q] of Object.entries(before)) expect(bones[n].quaternion.equals(q)).toBe(true);
  });
});

describe('ConfidentPose — abduction effacée par le fondu du geste (§2C.18, option d)', () => {
  it('abduction × (1 − poids du geste) : nulle à poids 1, entière à poids 0, moitié à 0,5', () => {
    const angleAt = (gw: number) => {
      const { bones, h } = rig();
      const before = bones.leftUpperArm.quaternion.clone();
      const pose = new ConfidentPose(1); const t = new BoneTweaks();
      pose.apply(t, h as never, true, 1 / 30, gw);
      return 2 * THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.abs(before.dot(bones.leftUpperArm.quaternion)))));
    };
    const full = CONFIDENT.armAbductDeg + CONFIDENT.shoulderDepressDeg;
    expect(angleAt(0)).toBeCloseTo(full, 3);
    expect(angleAt(0.5)).toBeCloseTo(full / 2, 3);
    expect(angleAt(1)).toBeCloseTo(0, 6);
  });
});

describe('ConfidentPose — épaules remontées (§2C.19, ?shoulders=1)', () => {
  const run = (raise: boolean, gw: number, frames = 1) => {
    const { root, bones, h } = rig();
    const pose = new ConfidentPose(1, raise); const t = new BoneTweaks();
    for (let i = 0; i < frames; i++) { t.restore(); pose.apply(t, h as never, true, 1 / 30, gw); }
    root.updateMatrixWorld(true);
    const ua = wpos(bones.leftUpperArm), el = wpos(bones.leftLowerArm);
    return { y: ua.y, dir: el.clone().sub(ua).normalize(), raise: pose.getDebug().shoulderRaiseDeg };
  };
  it('épaule plus haute qu’avec l’abaissement, direction du bras quasi conservée (écart seul)', () => {
    const down = run(false, 0), up = run(true, 0);
    expect(up.y).toBeGreaterThan(down.y + 0.005);
    expect(up.raise).toBeCloseTo(CONFIDENT.shoulderRaiseDeg, 6);
    // abaissement compensé (4°) contre élévation compensée (8,5°) : le bras garde son écart de 5°
    expect(THREE.MathUtils.radToDeg(up.dir.angleTo(down.dir))).toBeLessThan(1);
  });
  it('geste plein : élévation effacée à vitesse bornée (<= 16°/s), jamais d’un coup', () => {
    const one = run(true, 1, 1);
    expect(CONFIDENT.shoulderRaiseDeg - one.raise).toBeLessThanOrEqual(16 / 30 + 1e-9);
    expect(run(true, 1, 30).raise).toBe(0);
  });
});
