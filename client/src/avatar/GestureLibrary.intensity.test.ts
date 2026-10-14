import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GestureLibrary, GESTURE_INTENSITY_DEFAULT, INTENSITY_EXEMPT_TAGS, canonicalizeQuaternionTracks } from './GestureLibrary.js';

/**
 * NEXORA-FIX2 §2C.9 — intensité des gestes (haut du corps, [0.4, 1.0]).
 * (1) à 0,6, le poids effectif d'une action haut du corps vaut 0,6 × poids
 *     de fondu, et l'ancre reste à 1 ;
 * (2) le changement à chaud met à jour une action déjà active ;
 * (4) toutes les valeurs liées restent finies à 0,4 / 0,6 / 1,0 (garde NaN).
 * (3) flicker + stance : suites existantes rejouées (voir run global).
 */

const DT = 1 / 30;

function heldArm(): THREE.QuaternionKeyframeTrack {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 4);
  const h = [q.x, q.y, q.z, q.w];
  return new THREE.QuaternionKeyframeTrack('armL.quaternion', [0, 2.5, 5], [...h, ...h, ...h]);
}

function constFoot(x: number): THREE.VectorKeyframeTrack {
  return new THREE.VectorKeyframeTrack('foot.position', [0, 1, 2], [x, 0, 0, x, 0, 0, x, 0, 0]);
}

function emptyClip(name: string): THREE.AnimationClip {
  return new THREE.AnimationClip(name, 2.0, []);
}

/**
 * Humanoïde factice : mappe leftUpperArm -> bras de test (inclus dans
 * upperNodes donc atténué, comme en production) et leftFoot -> pied
 * (registre jambes, jamais atténué).
 */
function fakeHumanoid(arm: THREE.Object3D, foot: THREE.Object3D): unknown {
  return {
    getNormalizedBoneNode: (name: string): THREE.Object3D | null => {
      if (name === 'leftUpperArm') return arm;
      if (name === 'leftFoot') return foot;
      return null;
    },
  };
}

async function makeLib(): Promise<{ lib: GestureLibrary; armL: THREE.Object3D; foot: THREE.Object3D }> {
  const scene = new THREE.Scene();
  const armL = new THREE.Object3D();
  armL.name = 'armL';
  const foot = new THREE.Object3D();
  foot.name = 'foot';
  scene.add(armL, foot);
  const lib = new GestureLibrary();
  lib.attach({ scene, lookAt: null, humanoid: fakeHumanoid(armL, foot) } as never);
  lib.setCollisionWindowMs(0);
  const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
  clips.set('idle-base#lower', new THREE.AnimationClip('idle-base#lower', 2.0, [constFoot(0.15)]));
  clips.set('idle#upper', emptyClip('idle#upper'));
  clips.set('point#upper', new THREE.AnimationClip('point#upper', 5.0, [heldArm()]));
  clips.set('hesitating#upper', new THREE.AnimationClip('hesitating#upper', 5.0, [heldArm()]));
  clips.set('scratch-head#upper', new THREE.AnimationClip('scratch-head#upper', 5.0, [heldArm()]));
  clips.set('confused#upper', new THREE.AnimationClip('confused#upper', 5.0, [heldArm()]));
  const internals = lib as unknown as { ensureAnchor: () => Promise<void>; startMoodClip: (t: string, l: boolean) => Promise<void> };
  await internals.ensureAnchor();
  await internals.startMoodClip('idle', true);
  for (let i = 0; i < 10; i++) lib.update(DT);
  return { lib, armL, foot };
}

function eff(lib: GestureLibrary): { mood: number; one: number; anchor: number } {
  const st = lib.getDebugState();
  return { mood: st.moodWeight, one: st.oneshotWeight, anchor: st.anchorWeight };
}

function elevationOf(node: THREE.Object3D): number {
  const w = Math.min(1, Math.abs(node.quaternion.w));
  return 2 * THREE.MathUtils.radToDeg(Math.acos(w));
}

describe('GestureLibrary §2C.9 (intensité)', () => {
  it('défaut 0.6 ; bornes [0.4, 1.0] ; NaN ignoré', async () => {
    const { lib } = makeLibSync();
    expect(lib.getIntensity()).toBe(GESTURE_INTENSITY_DEFAULT);
    expect(lib.setIntensity(0.6)).toBeCloseTo(0.6, 5);
    expect(lib.setIntensity(2)).toBeCloseTo(1.0, 5);
    expect(lib.setIntensity(0.1)).toBeCloseTo(0.4, 5);
    expect(lib.setIntensity(NaN)).toBeCloseTo(0.4, 5);
    lib.detach();
  });

  it('(1) à 0,6 : pose atténuée ~0,6 (base live), mixer à 1, ancre à 1', async () => {
    // Même scénario joué à 1,0 puis 0,6, avec repos réécrit avant chaque
    // update (comme applyRestPoseBase en production : base fraîche).
    const run = async (k: number): Promise<{ hold: number; anchor: number; oneW: number }> => {
      const { lib, armL, foot } = await makeLib();
      lib.setIntensity(k);
      expect(await lib.play('point', { explicit: true, source: 'debug' })).toBe(true);
      let hold = 0;
      for (let f = 0; f < 40; f++) {
        armL.quaternion.identity();
        foot.position.set(0, 0, 0);
        lib.update(DT);
        await Promise.resolve();
        if (f >= 15) hold = elevationOf(armL);
      }
      const w = eff(lib);
      const res = { hold, anchor: w.anchor, oneW: w.one };
      lib.detach();
      return res;
    };
    const full = await run(1.0);
    const soft = await run(0.6);
    // Mixer inchangé (poids 1, fondus identiques) ; ancre à 1 dans les 2 cas.
    expect(full.oneW).toBeCloseTo(1, 1);
    expect(soft.oneW).toBeCloseTo(1, 1);
    expect(full.anchor).toBeCloseTo(1, 2);
    expect(soft.anchor).toBeCloseTo(1, 2);
    // Pose : atténuation ~0,6 par rapport au repos (ici repos = identité).
    expect(full.hold).toBeGreaterThan(40);
    expect(soft.hold / full.hold).toBeCloseTo(0.6, 1);
  });

  it('(2) changement à chaud : la pose suit sans rejouer', async () => {
    const { lib, armL, foot } = await makeLib();
    lib.setIntensity(1.0); // §2C.9b : défaut = 0.6, override explicite
    expect(await lib.play('point', { explicit: true, source: 'debug' })).toBe(true);
    const elevAt = async (frames: number): Promise<number> => {
      let e = 0;
      for (let i = 0; i < frames; i++) {
        armL.quaternion.identity();
        foot.position.set(0, 0, 0);
        lib.update(DT);
        await Promise.resolve();
        e = elevationOf(armL);
      }
      return e;
    };
    // kEff rampe de 0.6 → 1.0 en ~8 frames (1.5/s × DT = 0.05/frame)
    const eFull = await elevAt(20);
    expect(eFull).toBeGreaterThan(40);
    expect(lib.setIntensity(0.5)).toBeCloseTo(0.5, 5);
    // kEff rampe de 1.0 → 0.5 en ~10 frames
    const eSoft = await elevAt(15);
    expect(eSoft / eFull).toBeCloseTo(0.5, 1);
    expect(eff(lib).anchor).toBeCloseTo(1, 2);
    lib.detach();
  });

  it('(4) valeurs finies à 0,4 / 0,6 / 1,0 avec resets externes (garde NaN)', async () => {
    for (const k of [0.4, 0.6, 1.0]) {
      const { lib, armL, foot } = await makeLib();
      lib.setIntensity(k);
      expect(await lib.play('point', { explicit: true, source: 'debug' })).toBe(true);
      let vmax = 0;
      let prev: THREE.Vector3 | null = null;
      for (let f = 0; f < 60; f++) {
        // Comme applyRestPoseBase : repos réécrit hors mixer avant update.
        armL.quaternion.identity();
        foot.position.set(0, 0, 0);
        lib.update(DT);
        await Promise.resolve();
        for (const v of [...armL.quaternion.toArray(), ...foot.position.toArray()]) {
          expect(Number.isFinite(v), `k=${k} frame ${f}`).toBe(true);
        }
        const p = armL.getWorldPosition(new THREE.Vector3());
        if (prev) vmax = Math.max(vmax, p.distanceTo(prev) / DT);
        prev = p;
      }
      // Pas de téléportation (garde anti-flip : hesitating faisait 12 m/s).
      expect(vmax).toBeLessThan(5);
      lib.detach();
    }
  });

  it('clip synthétique exempté vs non exempté : pose 1.0 vs atténuée', async () => {
    expect(INTENSITY_EXEMPT_TAGS).toContain('hesitating');
    expect(INTENSITY_EXEMPT_TAGS).toContain('scratch-head');
    expect(INTENSITY_EXEMPT_TAGS).toContain('confused');

    // Run avec 'point' (non exempté) à intensité 0.6
    const { lib: libNorm, armL: armNorm } = await makeLib();
    libNorm.setIntensity(0.6);
    expect(await libNorm.play('point', { explicit: true, source: 'debug' })).toBe(true);
    for (let f = 0; f < 30; f++) {
      armNorm.quaternion.identity();
      libNorm.update(DT);
    }
    const elevNorm = elevationOf(armNorm);
    libNorm.detach();

    // Run avec 'hesitating' (exempté) à intensité 0.6
    const { lib: libExempt, armL: armExempt } = await makeLib();
    libExempt.setIntensity(0.6);
    expect(await libExempt.play('hesitating', { explicit: true, source: 'debug' })).toBe(true);
    // kEff converge de 0.6 vers 1.0 (vitesse <= 1.5/s, soit ~9 frames à 30fps)
    for (let f = 0; f < 30; f++) {
      armExempt.quaternion.identity();
      libExempt.update(DT);
    }
    const elevExempt = elevationOf(armExempt);
    expect(libExempt.getEffectiveIntensity()).toBeCloseTo(1.0, 4);
    libExempt.detach();

    // Run avec 'confused' (§2C.9c, exempté) à intensité 0.6
    const { lib: libConfused, armL: armConfused } = await makeLib();
    libConfused.setIntensity(0.6);
    expect(await libConfused.play('confused', { explicit: true, source: 'debug' })).toBe(true);
    for (let f = 0; f < 30; f++) {
      armConfused.quaternion.identity();
      libConfused.update(DT);
    }
    const elevConfused = elevationOf(armConfused);
    expect(libConfused.getEffectiveIntensity()).toBeCloseTo(1.0, 4);
    libConfused.detach();

    // Run de référence à 1.0
    const { lib: libFull, armL: armFull } = await makeLib();
    libFull.setIntensity(1.0);
    expect(await libFull.play('point', { explicit: true, source: 'debug' })).toBe(true);
    for (let f = 0; f < 30; f++) {
      armFull.quaternion.identity();
      libFull.update(DT);
    }
    const elevFull = elevationOf(armFull);
    libFull.detach();

    // Les clips exemptés sont à la pose 1.0 (ratio ~ 1.0), le non exempté est à ~ 0.6
    expect(elevExempt / elevFull).toBeCloseTo(1.0, 1);
    expect(elevConfused / elevFull).toBeCloseTo(1.0, 1);
    expect(elevNorm / elevFull).toBeCloseTo(0.6, 1);
  });

  it('transition : |kEff(n+1) - kEff(n)| <= 1.5 * delta à chaque frame et valeurs finies', async () => {
    const { lib, armL } = await makeLib();
    lib.setIntensity(0.6);
    expect(lib.getEffectiveIntensity()).toBeCloseTo(0.6, 5);

    // Déclenchement d'un one-shot exempté
    expect(await lib.play('hesitating', { explicit: true, source: 'debug' })).toBe(true);

    let prevK = lib.getEffectiveIntensity();
    for (let f = 0; f < 40; f++) {
      armL.quaternion.identity();
      lib.update(DT);
      const currK = lib.getEffectiveIntensity();
      expect(Number.isFinite(currK)).toBe(true);
      const step = Math.abs(currK - prevK);
      expect(step).toBeLessThanOrEqual(1.5 * DT + 1e-6);
      prevK = currK;
    }
    expect(lib.getEffectiveIntensity()).toBeCloseTo(1.0, 4);

    // Fin du geste exempté : play d'un geste non exempté ou arrêt
    expect(await lib.play('point', { explicit: true, source: 'debug' })).toBe(true);
    prevK = lib.getEffectiveIntensity();
    for (let f = 0; f < 40; f++) {
      armL.quaternion.identity();
      lib.update(DT);
      const currK = lib.getEffectiveIntensity();
      expect(Number.isFinite(currK)).toBe(true);
      const step = Math.abs(currK - prevK);
      expect(step).toBeLessThanOrEqual(1.5 * DT + 1e-6);
      prevK = currK;
    }
    expect(lib.getEffectiveIntensity()).toBeCloseTo(0.6, 4);

    lib.detach();
  });

  it('intensité 1.0 : aucune altération de pose', async () => {
    const { lib, armL } = await makeLib();
    lib.setIntensity(1.0);
    expect(await lib.play('point', { explicit: true, source: 'debug' })).toBe(true);

    for (let f = 0; f < 30; f++) {
      armL.quaternion.identity();
      lib.update(DT);
    }
    const elev = elevationOf(armL);
    expect(elev).toBeGreaterThan(40);
    expect(lib.getEffectiveIntensity()).toBeCloseTo(1.0, 5);
    lib.detach();
  });
});

function makeLibSync(): { lib: GestureLibrary } {
  const scene = new THREE.Scene();
  const lib = new GestureLibrary();
  lib.attach({ scene, lookAt: null, humanoid: null } as never);
  return { lib };
}

describe('canonicalizeQuaternionTracks §2C.9 (flips de signe)', () => {
  it('retourne les clés à produit scalaire négatif (même rotation)', () => {
    // q1 = +90° autour de Z, q2 = même rotation signée - (flip de données).
    const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const track = new THREE.QuaternionKeyframeTrack('arm.quaternion', [0, 1], [
      q1.x, q1.y, q1.z, q1.w, -q1.x, -q1.y, -q1.z, -q1.w,
    ]);
    const clip = new THREE.AnimationClip('flip', 1.0, [track]);
    expect(canonicalizeQuaternionTracks(clip)).toBe(1);
    const v = track.values;
    // Même rotation qu'avant (q ≡ -q), signe continu.
    const dot = v[0] * v[4] + v[1] * v[5] + v[2] * v[6] + v[3] * v[7];
    expect(dot).toBeGreaterThan(0);
    // Précision float32 du stockage des pistes : 2 décimales suffisent.
    expect(new THREE.Quaternion(v[4], v[5], v[6], v[7]).angleTo(q1)).toBeCloseTo(0, 2);
    // Second passage : déjà propre, 0 flip.
    expect(canonicalizeQuaternionTracks(clip)).toBe(0);
  });

  it('aucun flip sur données propres (0 retourné)', () => {
    const track = new THREE.QuaternionKeyframeTrack('arm.quaternion', [0, 1, 2], [
      0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1,
    ]);
    expect(canonicalizeQuaternionTracks(new THREE.AnimationClip('clean', 2.0, [track]))).toBe(0);
  });

  it('flip à 0,6 : pas de téléportation (vitesse bornée, pose tenue)', async () => {
    // Piste avec flip q -> -q entre clés 1 et 2 (même rotation) : sans
    // canonicalisation, la branche orig-mix (poids < 1) en faisait une vraie
    // discontinuité (hesitating 12 m/s à 0,6). Via la bibliothèque (qui
    // canonicalise au chargement), la trajectoire reste lisse.
    const scene = new THREE.Scene();
    const arm = new THREE.Object3D();
    arm.name = 'arm';
    scene.add(arm);
    const lib = new GestureLibrary();
    lib.attach({ scene, lookAt: null, humanoid: fakeHumanoid(arm, new THREE.Object3D()) } as never);
    lib.setCollisionWindowMs(0);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 4);
    const half = [q.x, q.y, q.z, q.w];
    const negHalf = [-q.x, -q.y, -q.z, -q.w];
    const id = [0, 0, 0, 1];
    // Clés : repos -> +45° -> -45°(flip) -> repos, 4 s.
    const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
    const raw = new THREE.AnimationClip('point#upper', 4.0, [
      new THREE.QuaternionKeyframeTrack('arm.quaternion', [0, 1, 2, 3, 4], [...id, ...half, ...negHalf, ...half, ...id]),
    ]);
    canonicalizeQuaternionTracks(raw);
    clips.set('point#upper', raw);
    clips.set('idle#upper', emptyClip('idle#upper'));
    clips.set('idle-base#lower', new THREE.AnimationClip('idle-base#lower', 2.0, []));
    const internals = lib as unknown as { ensureAnchor: () => Promise<void> };
    await internals.ensureAnchor();
    lib.setIntensity(0.6);
    expect(await lib.play('point', { explicit: true, source: 'debug' })).toBe(true);
    let prev: THREE.Vector3 | null = null;
    let vmax = 0;
    for (let f = 0; f < 120; f++) {
      arm.quaternion.identity();
      lib.update(DT);
      await Promise.resolve();
      const p = arm.getWorldPosition(new THREE.Vector3());
      if (prev) vmax = Math.max(vmax, p.distanceTo(prev) / DT);
      prev = p;
      expect(Number.isFinite(p.x + p.y + p.z), `frame ${f}`).toBe(true);
    }
    // Sans le correctif : ~2× la vitesse du clip (discontinuité) ; avec : lisse.
    expect(vmax).toBeLessThan(3);
    lib.detach();
  });
});
