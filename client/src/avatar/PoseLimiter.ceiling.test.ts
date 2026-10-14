import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PoseLimiter } from './PoseLimiter.js';

/**
 * NEXORA-FIX2 §2C.8 ÉTAPE 1c — plafond DUR réel du limiteur.
 * Protocole : entrée extrême tenue (clip qui maintiendrait la pose),
 * 600 frames à dt fixe, mesure en angles MONDE de la tête exactement comme
 * l'audit (forward +Z, pitch = asin(f.y), yaw = atan2(f.x, f.z),
 * roll = atan2(-up.x, up.y)). Tableau : limite nominale / plafond mesuré /
 * borne d'audit — voir sortie console + docs/GESTURE_AUDIT.md.
 */

const DT = 1 / 30;

function makeHumanoid(): { humanoid: { getNormalizedBoneNode: (n: string) => THREE.Object3D | null }; head: THREE.Object3D; neck: THREE.Object3D } {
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
  return { humanoid: { getNormalizedBoneNode: (n: string) => nodes[n] ?? null }, head, neck };
}

function worldAngles(head: THREE.Object3D): { pitch: number; yaw: number; roll: number } {
  head.updateWorldMatrix(true, false);
  const q = head.getWorldQuaternion(new THREE.Quaternion()).normalize();
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  return {
    pitch: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1))),
    yaw: THREE.MathUtils.radToDeg(Math.atan2(fwd.x, fwd.z)),
    roll: THREE.MathUtils.radToDeg(Math.atan2(-up.x, up.y)),
  };
}

/** Entrée extrême tenue + limiteur répété = régime établi (plafond dur). */
function ceiling(
  setInput: (head: THREE.Object3D, neck: THREE.Object3D) => void,
  board: boolean,
  pick: (a: { pitch: number; yaw: number; roll: number }) => number
): number {
  const { humanoid, head, neck } = makeHumanoid();
  const limiter = new PoseLimiter();
  let out = 0;
  for (let f = 0; f < 600; f++) {
    // Le clip écrase la pose à chaque frame (comme applyRestPoseBase + mixer),
    // puis le limiteur corrige — le régime établi est le plafond.
    for (const torso of ['hips', 'spine', 'chest', 'upperChest']) {
      humanoid.getNormalizedBoneNode(torso)?.rotation.set(0, 0, 0);
    }
    neck.quaternion.identity();
    setInput(head, neck);
    head.updateWorldMatrix(true, false);
    limiter.limit(humanoid as never, DT, board ? 'point-board' : null);
    out = pick(worldAngles(head));
  }
  return Math.round(out * 100) / 100;
}

const eulerHead = (x: number, y: number, z: number) => (head: THREE.Object3D) => {
  head.quaternion.setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z), 'YXZ'));
};

/**
 * Constat §2C.8-1c (STOP-1) : sous entrée tenue ré-appliquée (cas réel :
 * le mixer réécrit le clip à chaque frame), la sortie N'EST PAS la
 * nominale mais le genou doux en un pas : sortie = nominale + (excès)*0.2.
 * Il n'y a donc PAS de plafond dur indépendant de l'entrée (pente 0.2
 * au-delà des bornes). Vérifié : thankful monde -23.8° == -18 + (-47.5+18)
 * * 0.2 à 0.1° près (raw ≈ -47.5° tenu par le clip) — le limiteur fait ce
 * qui est documenté. Le plancher à l'entrée extrême -90° vaut -32.4°,
 * inférieur à -23.9° → §2c branche 1 (borne dérivée, voir AUDIT_CRITERIA).
 */
describe('PoseLimiter §2C.8 (plafond dur, ÉTAPE 1c)', () => {
  it('plafonds mesurés = genou doux documenté (tableau nominale / mesuré / borne audit)', () => {
    const soft = (v: number, lo: number, hi: number): number =>
      v > hi ? hi + (v - hi) * 0.2 : v < lo ? lo + (v - lo) * 0.2 : v;
    const cases = [
      { cas: 'pitch -90', lo: -18, hi: 12, raw: -90, board: false, pick: 'pitch', borne: -31.4 },
      { cas: 'pitch +90', lo: -18, hi: 12, raw: 90, board: false, pick: 'pitch', borne: 16 },
      { cas: 'roll +60', lo: -12, hi: 12, raw: 60, board: false, pick: 'roll', borne: 16 },
      { cas: 'roll -60', lo: -12, hi: 12, raw: -60, board: false, pick: 'roll', borne: -16 },
      { cas: 'yaw +120', lo: -30, hi: 30, raw: 120, board: false, pick: 'yaw', borne: 34 },
      { cas: 'yaw -120', lo: -30, hi: 30, raw: -120, board: false, pick: 'yaw', borne: -34 },
      { cas: 'yaw +120 tableau', lo: -45, hi: 45, raw: 120, board: true, pick: 'yaw', borne: 49 },
      { cas: 'yaw -120 tableau', lo: -45, hi: 45, raw: -120, board: true, pick: 'yaw', borne: -49 },
    ] as const;
    // NOTE euler X : x = -pitch (audit pitch + = haut, euler X + = bas).
    const rows = cases.map((c) => {
      const input = c.pick === 'pitch' ? eulerHead(-c.raw, 0, 0) : c.pick === 'roll' ? eulerHead(0, 0, c.raw) : eulerHead(0, c.raw, 0);
      const axePick = (a: { pitch: number; yaw: number; roll: number }): number =>
        c.pick === 'pitch' ? a.pitch : c.pick === 'roll' ? a.roll : a.yaw;
      // L'entrée euler produit un angle monde « raw » de même signe que
      // l'axe testé (pitch : x = -raw) ; l'attendu suit le même axe.
      const rawMonde = c.pick === 'pitch' ? c.raw : c.raw;
      const mesure = ceiling(input, c.board, axePick);
      return { cas: c.cas, nominale: c.pick === 'pitch' ? `${c.lo}/${c.hi}` : `±${c.hi}`, mesure, attenduGenouDoux: Math.round(soft(rawMonde, c.lo, c.hi) * 10) / 10, borne: c.borne };
    });
    console.table(rows);
    for (const r of rows) {
      expect(r.mesure, `${r.cas} = genou doux`).toBeCloseTo(r.attenduGenouDoux, 0);
    }
  });
});
