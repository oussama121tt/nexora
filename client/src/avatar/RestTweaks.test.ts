import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { BOARDTURN_MODE_DEFAULT } from '../config';
import { eyeWideTarget, eyeWideApplied, approachLinear, elbowRestActive, BoneTweaks, applyStance, applyElbowFlex, boardTurnStep, readBoardTurnMode, applyFeetYaw, footYawDeg, FEET_TOE_OUT_DEG, FEET_BONE_TO_BOOT_DEG, FEET_RATE_DEG_S, EYEWIDE_REST, EYEWIDE_ACTIVE } from './RestTweaks';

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

describe('RestTweaks — rotation vers le tableau (§2C.16)', () => {
  it('vitesse plafonnée, cible atteinte, retour à 0', () => {
    let y = 0; let vmax = 0;
    for (let i = 0; i < 60; i++) { const n = boardTurnStep(y, 30, 45, 1 / 30); vmax = Math.max(vmax, (n - y) * 30); y = n; }
    expect(vmax).toBeLessThanOrEqual(45 + 1e-9);
    expect(y).toBeGreaterThan(27);
    for (let i = 0; i < 120; i++) y = boardTurnStep(y, 0, 45, 1 / 30);
    expect(y).toBe(0);
  });
});

describe('RestTweaks — mode boardturn (§2C.17)', () => {
  it('défaut 2 (colonne, pieds immobiles) ; 0 et 1 restent disponibles', () => {
    expect(BOARDTURN_MODE_DEFAULT).toBe(2);
    expect(readBoardTurnMode('', BOARDTURN_MODE_DEFAULT)).toBe(2);
    expect(readBoardTurnMode('?boardturn=1', BOARDTURN_MODE_DEFAULT)).toBe(1);
    expect(readBoardTurnMode('?boardturn=0', BOARDTURN_MODE_DEFAULT)).toBe(0);
    expect(readBoardTurnMode('?boardturn=x', BOARDTURN_MODE_DEFAULT)).toBe(2);
    expect(readBoardTurnMode(null, BOARDTURN_MODE_DEFAULT)).toBe(2);
  });
});

describe('RestTweaks — pointes de pied symétriques (§2C.20)', () => {
  const footRig = (yawL: number, yawR: number) => {
    const bones: Record<string, THREE.Object3D> = {};
    const add = (n: string, p: THREE.Object3D, pos: [number, number, number]) => { const o = new THREE.Object3D(); o.position.set(...pos); p.add(o); bones[n] = o; return o; };
    const root = new THREE.Object3D(); const hips = add('hips', root, [0, 0.9, 0]);
    for (const [s, x, yaw, sg] of [['left', 0.16, yawL, 1], ['right', -0.16, yawR, -1]] as const) {
      const foot = add(`${s}Foot`, hips, [x, -0.85, 0]);
      const r = THREE.MathUtils.degToRad(yaw);
      add(`${s}Toes`, foot, [sg * Math.sin(r) * 0.13, -0.05, Math.cos(r) * 0.13]);
    }
    root.updateMatrixWorld(true);
    return { bones, h: { getNormalizedBoneNode: (n: string) => bones[n] ?? null } };
  };
  const yawOf = (b: Record<string, THREE.Object3D>, s: 'left' | 'right') => footYawDeg(b[`${s}Foot`].getWorldPosition(new THREE.Vector3()), b[`${s}Toes`].getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), s === 'left' ? 1 : -1);

  it('clip asymétrique (17° / 6,5° sur les os) -> pointes de botte à 10° des deux côtés, posé d’emblée', () => {
    const { bones, h } = footRig(17, 6.5);
    const t = new BoneTweaks(); const st: [number, number] = [NaN, NaN];
    applyFeetYaw(t, h as never, st, true, 1 / 30);
    for (const s of ['left', 'right'] as const) expect(yawOf(bones, s) + FEET_BONE_TO_BOOT_DEG).toBeCloseTo(FEET_TOE_OUT_DEG, 3);
    t.restore();
    expect(yawOf(bones, 'left')).toBeCloseTo(17, 6);
  });

  it('assise : correction ramenée à 0 à vitesse bornée', () => {
    const { h } = footRig(17, 6.5);
    const t = new BoneTweaks(); const st: [number, number] = [NaN, NaN];
    applyFeetYaw(t, h as never, st, true, 1 / 30);
    const before = st[0];
    t.restore(); applyFeetYaw(t, h as never, st, false, 1 / 30);
    expect(Math.abs(before) - Math.abs(st[0])).toBeCloseTo(FEET_RATE_DEG_S / 30, 6);
  });
});
