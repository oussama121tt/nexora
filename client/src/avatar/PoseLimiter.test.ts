import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PoseLimiter } from './PoseLimiter.js';

/**
 * NEXORA-FIX2 §2B.2 — tête clampée en ORIENTATION MONDE (mêmes formules que
 * l'audit : pitch = asin(forward.y), yaw = atan2(forward.x, forward.z),
 * roll = atan2(-up.x, up.y)), genou doux (excès ×0.2).
 */
function chain(): { root: THREE.Object3D; humanoid: { getNormalizedBoneNode: (n: string) => THREE.Object3D | null } } {
  const root = new THREE.Object3D();
  const hips = new THREE.Object3D();
  const spine = new THREE.Object3D();
  const chest = new THREE.Object3D();
  const upperChest = new THREE.Object3D();
  const neck = new THREE.Object3D();
  const head = new THREE.Object3D();
  root.add(hips);
  hips.add(spine);
  spine.add(chest);
  chest.add(upperChest);
  upperChest.add(neck);
  neck.add(head);
  const nodes: Record<string, THREE.Object3D> = { hips, spine, chest, upperChest, neck, head };
  return { root, humanoid: { getNormalizedBoneNode: (n: string) => nodes[n] ?? null } };
}

function worldAngles(head: THREE.Object3D): { pitch: number; yaw: number; roll: number } {
  head.updateWorldMatrix(true, false);
  const q = head.getWorldQuaternion(new THREE.Quaternion());
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  return {
    pitch: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1))),
    yaw: THREE.MathUtils.radToDeg(Math.atan2(fwd.x, fwd.z)),
    roll: THREE.MathUtils.radToDeg(Math.atan2(-up.x, up.y)),
  };
}

describe('PoseLimiter §2B.2 (monde)', () => {
  it('contient l\'inclinaison cumulée du tronc (yaw monde 70° → ~38°)', () => {
    const { root, humanoid } = chain();
    const chest = humanoid.getNormalizedBoneNode('chest')!;
    const head = humanoid.getNormalizedBoneNode('head')!;
    // Tronc tourné à 50° (limiteur torse : 35 + 15×0.2 = 38°) + tête 20°.
    chest.rotation.y = THREE.MathUtils.degToRad(50);
    head.rotation.y = THREE.MathUtils.degToRad(20);
    root.updateWorldMatrix(true, true);
    const limiter = new PoseLimiter();
    for (let i = 0; i < 60; i++) {
      limiter.limit(humanoid as never, 1 / 30, null);
      root.updateWorldMatrix(true, true);
    }
    const a = worldAngles(head);
    // Monde clampé à 30 + excès×0.2 ≈ 38° (l'ancien limiteur local laissait 70°).
    expect(a.yaw).toBeGreaterThan(25);
    expect(a.yaw).toBeLessThan(45);
  });

  it('pitch monde +40° → ~+17.6° (12 + 28×0.2), pas de snap', () => {
    const { root, humanoid } = chain();
    const chest = humanoid.getNormalizedBoneNode('chest')!;
    const head = humanoid.getNormalizedBoneNode('head')!;
    // Euler X négatif = pitch vers le haut (audit positif).
    chest.rotation.x = THREE.MathUtils.degToRad(-25);
    head.rotation.x = THREE.MathUtils.degToRad(-15);
    root.updateWorldMatrix(true, true);
    const limiter = new PoseLimiter();
    for (let i = 0; i < 60; i++) {
      limiter.limit(humanoid as never, 1 / 30, null);
      root.updateWorldMatrix(true, true);
    }
    const a = worldAngles(head);
    expect(a.pitch).toBeGreaterThan(5);
    expect(a.pitch).toBeLessThan(20);
  });

  it('torse : |yaw| <= 35 (45 tableau), colonne pitch |12| roll |8|', () => {
    const { humanoid } = chain();
    const chest = humanoid.getNormalizedBoneNode('chest')!;
    chest.rotation.set(THREE.MathUtils.degToRad(30), THREE.MathUtils.degToRad(50), THREE.MathUtils.degToRad(20));
    new PoseLimiter().limit(humanoid as never, 10, null);
    expect(THREE.MathUtils.radToDeg(chest.rotation.y)).toBeCloseTo(38, 0);
    expect(THREE.MathUtils.radToDeg(chest.rotation.x)).toBeCloseTo(15.6, 0);
    expect(THREE.MathUtils.radToDeg(chest.rotation.z)).toBeCloseTo(10.4, 0);
    chest.rotation.set(0, THREE.MathUtils.degToRad(50), 0);
    new PoseLimiter().limit(humanoid as never, 10, 'point-board');
    expect(THREE.MathUtils.radToDeg(chest.rotation.y)).toBeCloseTo(46, 0);
  });

  it('laisse passer les petites rotations', () => {
    const { root, humanoid } = chain();
    const head = humanoid.getNormalizedBoneNode('head')!;
    // Euler X +0.1 = pitch ≈ -5.7° (vers le bas), dans l'enveloppe : inchangé.
    head.rotation.set(0.1, -0.2, 0.05);
    root.updateWorldMatrix(true, true);
    new PoseLimiter().limit(humanoid as never, 1 / 30, null);
    const a = worldAngles(head);
    expect(a.pitch).toBeCloseTo(-THREE.MathUtils.radToDeg(0.1), 0);
  });
});
