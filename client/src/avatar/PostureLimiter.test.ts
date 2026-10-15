import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import type { VRMHumanoid } from '@pixiv/three-vrm';
import {
  PostureLimiter,
  DEFAULT_POSTURE_CONFIG,
  leanDeg,
  bustDesiredDeg,
  headDesiredDeg,
  isExpressive,
  smoothToward,
  leanGainPerRad,
} from './PostureLimiter';
import { AvatarController } from './AvatarController';

/** NEXORA-FIX2 §2C.11 — limiteur de posture (buste + tête). */

const F = { x: 0, y: 0, z: 1 };
const U = { x: 0, y: 1, z: 0 };
const cfg = DEFAULT_POSTURE_CONFIG;

describe('PostureLimiter — fonctions pures', () => {
  it('leanDeg : vertical 0°, avant positif, arrière négatif, NaN -> 0', () => {
    expect(leanDeg({ x: 0, y: 1, z: 0 }, F, U)).toBeCloseTo(0, 6);
    expect(leanDeg({ x: 0, y: 1, z: Math.tan(THREE.MathUtils.degToRad(10)) }, F, U)).toBeCloseTo(10, 4);
    expect(leanDeg({ x: 0, y: 1, z: -0.1 }, F, U)).toBeLessThan(0);
    expect(leanDeg({ x: NaN, y: NaN, z: NaN }, F, U)).toBe(0);
  });

  it('cibles repos 2° / parole 3°, correction >= 0 seulement, saturée à 9°', () => {
    expect(bustDesiredDeg(5, false)).toBeCloseTo(3, 6);
    expect(bustDesiredDeg(5, true)).toBeCloseTo(2, 6);
    expect(bustDesiredDeg(1, false)).toBe(0); // jamais vers l'arrière
    expect(bustDesiredDeg(-4, true)).toBe(0);
    expect(bustDesiredDeg(30, false)).toBe(cfg.leanMaxDeg);
    expect(bustDesiredDeg(NaN, false)).toBe(0);
  });

  it('tête : fenêtre normale [-4, +3], assouplie [-6, +8], saturation ±12°, signe', () => {
    expect(headDesiredDeg(2, false)).toBe(0);
    expect(headDesiredDeg(7, false)).toBeCloseTo(4, 6); // relever de 4°
    expect(headDesiredDeg(-9, false)).toBeCloseTo(-5, 6); // baisser de 5°
    expect(headDesiredDeg(7, true)).toBe(0);
    expect(headDesiredDeg(12, true)).toBeCloseTo(4, 6);
    expect(headDesiredDeg(-13, true)).toBeCloseTo(-7, 6);
    expect(cfg.headMaxDeg).toBe(12);
    expect(headDesiredDeg(13.2, false)).toBeCloseTo(10.2, 6); // idle3 k = 1,0 : non saturé
    expect(headDesiredDeg(40, false)).toBe(cfg.headMaxDeg);
    expect(headDesiredDeg(-40, false)).toBe(-cfg.headMaxDeg);
    expect(headDesiredDeg(NaN, false)).toBe(0);
  });

  it('tags expressifs (mood ou geste)', () => {
    expect(isExpressive(['think', null])).toBe(true);
    expect(isExpressive([null, 'happy-idle2'])).toBe(true);
    expect(isExpressive(['gesturing2', 'idle-base'])).toBe(false);
    expect(isExpressive([null, undefined])).toBe(false);
  });

  it('lissage indépendant du framerate (même valeur à 30 et 120 Hz, sans plafond)', () => {
    let a = 0;
    let b = 0;
    for (let i = 0; i < 30; i++) a = smoothToward(a, 6, 1 / 30, 0.25, 0);
    for (let i = 0; i < 120; i++) b = smoothToward(b, 6, 1 / 120, 0.25, 0);
    expect(a).toBeCloseTo(b, 6);
    expect(a).toBeCloseTo(6 * (1 - Math.exp(-1 / 0.25)), 6);
  });

  it('plafond de vitesse, dt variable, dt <= 0 et NaN', () => {
    expect(smoothToward(0, 100, 0.1, 0.01, 18)).toBeCloseTo(1.8, 6);
    expect(smoothToward(0, 100, 0.02, 0.01, 18)).toBeCloseTo(0.36, 6);
    expect(smoothToward(2, 5, 0, 0.25, 18)).toBe(2);
    expect(smoothToward(2, 5, -1, 0.25, 18)).toBe(2);
    expect(smoothToward(2, NaN, 0.1, 0.25, 18)).toBe(2);
    expect(smoothToward(NaN, 5, 0.1, 0.25, 18)).toBe(0);
  });

  it('gain géométrique : pivot au bassin = 1, pivot plus haut < 1', () => {
    const hips = { x: 0, y: 1, z: 0 };
    const head = { x: 0, y: 1.6, z: 0.05 };
    const axis = { x: 1, y: 0, z: 0 }; // F × U = (0,0,1)×(0,1,0) = (-1,0,0) ; sens + vers l'arrière
    const back = { x: -1, y: 0, z: 0 };
    expect(leanGainPerRad(hips, head, hips, back, F, U)).toBeCloseTo(1, 3);
    const g = leanGainPerRad(hips, head, { x: 0, y: 1.3, z: 0.02 }, back, F, U);
    expect(g).toBeGreaterThan(0.3);
    expect(g).toBeLessThan(1);
    expect(leanGainPerRad(hips, hips, hips, axis, F, U)).toBe(0);
  });
});

/**
 * Chaîne synthétique hips -> spine -> chest -> upperChest -> neck -> head,
 * buste penché de `forwardDeg` ; face pitch d'origine = forwardDeg + headPitchDownDeg.
 * `pose()` réécrit tous les os comme le mixer à chaque image.
 */
function makeHumanoid(forwardDeg: number, headPitchDownDeg = 0) {
  const scene = new THREE.Scene();
  const mk = (y: number, parent: THREE.Object3D) => {
    const o = new THREE.Object3D();
    o.position.set(0, y, 0);
    parent.add(o);
    return o;
  };
  const hips = mk(1.0, scene);
  const spine = mk(0.1, hips);
  const chest = mk(0.15, spine);
  const upperChest = mk(0.15, chest);
  const neck = mk(0.15, upperChest);
  const head = mk(0.1, neck);
  // Penche vers l'avant (+Z) : rotation +X amène +Y vers +Z.
  spine.rotation.x = THREE.MathUtils.degToRad(forwardDeg);
  // Tête baissée : rotation +X de la tête (avant +Z vers -Y).
  head.rotation.x = THREE.MathUtils.degToRad(headPitchDownDeg);
  const bones: Record<string, THREE.Object3D> = { hips, spine, chest, upperChest, neck, head };
  const rest = Object.fromEntries(Object.entries(bones).map(([k, b]) => [k, b.quaternion.clone()]));
  const pose = (skip: string[] = []) => {
    for (const [k, b] of Object.entries(bones)) if (!skip.includes(k)) b.quaternion.copy(rest[k]);
  };
  const humanoid = { getNormalizedBoneNode: (n: string) => bones[n] ?? null } as unknown as VRMHumanoid;
  const pitchOf = (o: THREE.Object3D) => {
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
    return -THREE.MathUtils.radToDeg(Math.asin(f.y));
  };
  const measure = () => {
    scene.updateMatrixWorld(true);
    const ph = hips.getWorldPosition(new THREE.Vector3());
    const pt = head.getWorldPosition(new THREE.Vector3());
    return { lean: leanDeg(pt.sub(ph), F, U), facePitch: pitchOf(head) };
  };
  return { humanoid, bones, pose, measure };
}

const idleCtx = { speaking: false, sitting: false, oneshotTag: null, moodClip: 'idle-base' };

/** N images à 30 Hz, pose réécrite à chaque image ; renvoie les mesures. */
function run(h: ReturnType<typeof makeHumanoid>, lim: PostureLimiter, n: number, ctx: Partial<typeof idleCtx> = {}) {
  const out: Array<ReturnType<typeof h.measure>> = [];
  for (let i = 0; i < n; i++) {
    h.pose();
    lim.apply(h.humanoid, 1 / 30, { ...idleCtx, ...ctx });
    out.push(h.measure());
  }
  return out;
}

describe('PostureLimiter.apply — os synthétiques', () => {
  it('ramène le lean vers la cible (régime établi) sans toucher aux hanches', () => {
    const h = makeHumanoid(10, -8);
    const lim = new PostureLimiter();
    const before = h.measure().lean;
    const hips0 = h.bones.hips.quaternion.clone();
    const after = run(h, lim, 120).at(-1)!.lean;
    expect(before).toBeGreaterThan(8);
    // Pas de rétroaction : la compensation du cou avance un peu la tête (< 1°).
    expect(Math.abs(after - cfg.leanTargetIdleDeg)).toBeLessThan(1);
    expect(h.bones.hips.quaternion.equals(hips0)).toBe(true);
  });

  it('compensation : le face pitch reste celui du clip quand le buste recule', () => {
    const h = makeHumanoid(10, -8); // face pitch d'origine +2° (dans la fenêtre)
    const lim = new PostureLimiter();
    const m = run(h, lim, 120);
    const dbg = lim.getDebug();
    expect(dbg.facePitchDeg).toBeCloseTo(2, 3); // mesuré sur la pose post-mixer
    expect(dbg.bustDeg).toBeGreaterThan(5);
    expect(dbg.compDeg).toBeGreaterThan(dbg.bustDeg - 1e-6); // angle de rotation >= correction de lean
    expect(dbg.headDeg).toBe(0);
    for (const x of m) expect(x.facePitch).toBeCloseTo(2, 3);
  });

  it("la compensation n'entre pas dans le plafond de 12°", () => {
    // Buste saturé (lean 20 -> 9°) + face pitch d'origine 20° -> fenêtre saturée à 12°.
    const h = makeHumanoid(20, 0);
    const lim = new PostureLimiter();
    run(h, lim, 300);
    const dbg = lim.getDebug();
    expect(dbg.headDeg).toBeCloseTo(cfg.headMaxDeg, 3);
    expect(dbg.compDeg).toBeGreaterThan(cfg.leanMaxDeg - 1e-6);
    expect(h.measure().facePitch).toBeCloseTo(20 - cfg.headMaxDeg, 1);
  });

  it("fenêtre appliquée au face pitch d'origine (pas au pitch après buste)", () => {
    // Origine +10° (buste 10°, tête 0) : sans compensation le buste seul
    // relèverait déjà le visage ; la fenêtre lit +10° -> relève de 7° -> final +3°.
    const h = makeHumanoid(10, 0);
    const lim = new PostureLimiter();
    run(h, lim, 150);
    expect(lim.getDebug().facePitchDeg).toBeCloseTo(10, 3);
    expect(lim.getDebug().headDeg).toBeCloseTo(7, 2);
    expect(h.measure().facePitch).toBeCloseTo(cfg.faceWindowDeg[1], 1);
  });

  it('k = 0,6 et 1,0 (idle3 : +13,2° à k = 1,0) : face pitch ramené à +3°, lean à la cible', () => {
    for (const k of [0.6, 1.0]) {
      const lean0 = 8 * k;
      const h = makeHumanoid(lean0, 13.2 * k - lean0);
      const lim = new PostureLimiter();
      const last = run(h, lim, 150).at(-1)!;
      expect(lim.getDebug().facePitchDeg).toBeCloseTo(13.2 * k, 2);
      expect(last.facePitch).toBeCloseTo(cfg.faceWindowDeg[1], 1);
      expect(Math.abs(last.lean - cfg.leanTargetIdleDeg)).toBeLessThan(1);
    }
  });

  it("pas d'oscillation : approche monotone, régime établi immobile", () => {
    const h = makeHumanoid(10, 4); // origine +14°
    const lim = new PostureLimiter();
    const m = run(h, lim, 300);
    for (let i = 1; i < m.length; i++) {
      expect(m[i].facePitch).toBeLessThanOrEqual(m[i - 1].facePitch + 1e-6);
      expect(m[i].lean).toBeLessThanOrEqual(m[i - 1].lean + 1e-6);
    }
    expect(m.at(-1)!.facePitch).toBeGreaterThan(cfg.faceWindowDeg[1] - 1e-3); // pas de dépassement
    const tail = m.slice(-60);
    const span = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
    expect(span(tail.map((x) => x.facePitch))).toBeLessThan(0.01);
    expect(span(tail.map((x) => x.lean))).toBeLessThan(0.01);
  });

  it('bascule repos <-> parole : lean lissé (<= 18°/s), face pitch constant', () => {
    const h = makeHumanoid(10, -8);
    const lim = new PostureLimiter();
    run(h, lim, 120);
    const seq = [...run(h, lim, 90, { speaking: true }), ...run(h, lim, 90, { speaking: false }), ...run(h, lim, 90, { speaking: true })];
    let maxJump = 0;
    for (let i = 1; i < seq.length; i++) maxJump = Math.max(maxJump, Math.abs(seq[i].lean - seq[i - 1].lean));
    expect(maxJump * 30).toBeLessThanOrEqual(cfg.maxRateDegS + 1e-6);
    for (const x of seq) expect(x.facePitch).toBeCloseTo(2, 3);
    expect(Math.abs(seq[89].lean - cfg.leanTargetSpeakingDeg)).toBeLessThan(1);
    expect(Math.abs(seq[179].lean - cfg.leanTargetIdleDeg)).toBeLessThan(1);
    expect(seq[89].lean).toBeGreaterThan(seq[179].lean);
  });

  it('rotation appliquée du buste plafonnée à 18°/s (bascule brutale de clip)', () => {
    const lim = new PostureLimiter();
    const a = makeHumanoid(2, 0);
    run(a, lim, 60);
    // Bascule : même limiteur, nouveau clip penché de 20°.
    const b = makeHumanoid(20, -10);
    let prev = lim.getDebug().compDeg;
    let maxRate = 0;
    for (let i = 0; i < 120; i++) {
      b.pose();
      lim.apply(b.humanoid, 1 / 30, idleCtx);
      const c = lim.getDebug().compDeg;
      maxRate = Math.max(maxRate, Math.abs(c - prev) * 30);
      prev = c;
    }
    expect(maxRate).toBeLessThanOrEqual(cfg.maxRateDegS + 1e-6);
    expect(prev).toBeGreaterThan(cfg.leanMaxDeg); // régime établi atteint (rotation = lean / gain)
  });

  it('tête seule : fenêtre normale, assouplie pour un tag expressif, plafond 12°', () => {
    const final = (moodClip: string, down: number) => {
      const h = makeHumanoid(0, down);
      return run(h, new PostureLimiter(), 150, { moodClip }).at(-1)!.facePitch;
    };
    expect(final('idle-base', 10)).toBeCloseTo(cfg.faceWindowDeg[1], 1);
    expect(final('think', 10)).toBeCloseTo(cfg.faceWindowExpressiveDeg[1], 1);
    expect(final('idle-base', -9)).toBeCloseTo(cfg.faceWindowDeg[0], 1);
    // Saturation : 20° vers le bas = excès 17° > 12° -> reste 8°.
    expect(final('idle-base', 20)).toBeCloseTo(20 - cfg.headMaxDeg, 1);
  });

  it('pas de rétroaction : restore() rend la pose d\'avant correction (os non réécrits par le mixer)', () => {
    // upperChest n'est réécrit ni par le repos ni par le mixer (cas réel, k < 1).
    const h = makeHumanoid(10, 0);
    const lim = new PostureLimiter();
    const origin: number[] = [];
    for (let i = 0; i < 90; i++) {
      lim.restore();
      h.pose(['upperChest']);
      origin.push(h.measure().lean);
      lim.apply(h.humanoid, 1 / 30, idleCtx);
    }
    for (const l of origin) expect(l).toBeCloseTo(origin[0], 6);
    lim.restore();
    const q = h.bones.upperChest.quaternion;
    expect(Math.abs(q.w)).toBeCloseTo(1, 9);
  });

  it('désactivé assis et pour point-board/present-board (pose inchangée)', () => {
    for (const ctx of [{ ...idleCtx, sitting: true }, { ...idleCtx, oneshotTag: 'point-board' }, { ...idleCtx, oneshotTag: 'present-board' }]) {
      const { humanoid, measure } = makeHumanoid(10, 5);
      const lim = new PostureLimiter();
      const before = measure();
      lim.apply(humanoid, 1 / 30, ctx);
      expect(measure().lean).toBeCloseTo(before.lean, 6);
      expect(measure().facePitch).toBeCloseTo(before.facePitch, 6);
      expect(lim.getDebug().bustDeg).toBe(0);
      expect(lim.getDebug().compDeg).toBe(0);
      expect(lim.getDebug().active).toBe(false);
    }
  });

  it('jamais de NaN, même avec dt nul ou os absents', () => {
    const { humanoid, bones, measure } = makeHumanoid(10, 10);
    const lim = new PostureLimiter();
    lim.apply(humanoid, 0, idleCtx);
    lim.apply(humanoid, NaN, idleCtx);
    lim.apply({ getNormalizedBoneNode: () => null } as unknown as VRMHumanoid, 1 / 30, idleCtx);
    const m = measure();
    expect(Number.isFinite(m.lean) && Number.isFinite(m.facePitch)).toBe(true);
    for (const b of Object.values(bones)) expect([b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w].every(Number.isFinite)).toBe(true);
  });

  it("reset remet l'état de lissage à zéro", () => {
    const h = makeHumanoid(10, 10);
    const lim = new PostureLimiter();
    run(h, lim, 30);
    expect(lim.getDebug().bustDeg).toBeGreaterThan(0);
    lim.reset();
    expect(lim.getDebug().bustDeg).toBe(0);
    expect(lim.getDebug().headDeg).toBe(0);
    expect(lim.getDebug().compDeg).toBe(0);
  });
});

describe('AvatarController — posture (§2C.11)', () => {
  it('remise à zéro du limiteur au début de l\'audit', async () => {
    const avatar = new AvatarController(new THREE.Scene());
    const lim = (avatar as unknown as { postureLimiter: PostureLimiter }).postureLimiter;
    lim.stepBust(9, false, true, 1);
    expect(lim.stepBust(9, false, true, 0)).toBeGreaterThan(0);
    await avatar.beginGestureAudit();
    expect(lim.stepBust(9, false, true, 0)).toBe(0);
    avatar.endGestureAudit();
  });

  it('signal « parole » = humeur de la GestureLibrary (SPEAK_POOL), état avatar sinon', () => {
    const avatar = new AvatarController(new THREE.Scene());
    const priv = avatar as unknown as { gestureLibrary: unknown; isSpeakingForPosture: () => boolean };
    // Sans bibliothèque : état avatar.
    avatar.setState('speaking');
    expect(priv.isSpeakingForPosture()).toBe(true);
    avatar.setState('idle');
    expect(priv.isSpeakingForPosture()).toBe(false);
    // Avec bibliothèque : l'humeur prime, même si l'état diverge (assistantError, audit).
    let mood = 'speaking';
    priv.gestureLibrary = { attached: true, getMood: () => mood };
    avatar.setState('idle');
    expect(priv.isSpeakingForPosture()).toBe(true);
    mood = 'thinking';
    avatar.setState('speaking');
    expect(priv.isSpeakingForPosture()).toBe(false);
  });

  it('?posture=0 désactive, ?posture=1 / absent active ; setPostureEnabled', () => {
    window.history.replaceState(null, '', '/?posture=0');
    expect(new AvatarController(new THREE.Scene()).isPostureEnabled()).toBe(false);
    window.history.replaceState(null, '', '/?posture=1');
    expect(new AvatarController(new THREE.Scene()).isPostureEnabled()).toBe(true);
    window.history.replaceState(null, '', '/');
    const a = new AvatarController(new THREE.Scene());
    expect(a.isPostureEnabled()).toBe(true);
    expect(a.setPostureEnabled(false)).toBe(false);
    expect(a.isPostureEnabled()).toBe(false);
  });
});
