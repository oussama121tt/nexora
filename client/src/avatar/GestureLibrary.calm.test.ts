import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GestureLibrary, CALM_IDLE_POOL, SPEECH_BACKGROUND_CLIP, SPEECH_ONESHOT_MAX_S } from './GestureLibrary.js';

/**
 * NEXORA-FIX2 §2C.18 — calmidle et speechfix sur une scène factice (aucun
 * .vrma) : un bras « armL » relié à leftUpperArm, clips injectés.
 */
function quatZ(deg: number): [number, number, number, number] {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(deg));
  return [q.x, q.y, q.z, q.w];
}
function holdClip(name: string, deg: number, duration = 2): THREE.AnimationClip {
  return new THREE.AnimationClip(name, duration, [new THREE.QuaternionKeyframeTrack('armL.quaternion', [0, duration], [...quatZ(deg), ...quatZ(deg)])]);
}
const angleOf = (n: THREE.Object3D) => 2 * THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.abs(n.quaternion.w))));
const tick = () => new Promise((r) => setTimeout(r, 20));

function setup(calm: boolean, speech: boolean) {
  const scene = new THREE.Scene();
  const armL = new THREE.Object3D();
  armL.name = 'armL';
  scene.add(armL);
  const humanoid = { getNormalizedBoneNode: (b: string) => (b === 'leftUpperArm' ? armL : null) };
  const lib = new GestureLibrary();
  lib.setCalmIdle(calm);
  lib.setSpeechFix(speech);
  const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
  for (const [tag, deg, dur] of [['idle', 10, 2], ['idle-base', 10, 2], ['happy-idle', 10, 2], ['think', 50, 2], ['gesturing2', 30, 20.8], ['presenting', 60, 3], ['encouraging', 60, 2.5], ['hesitating', 40, 3], ['scratch-head', 80, 2.4]] as const) {
    clips.set(`${tag}#upper`, holdClip(`${tag}#upper`, deg, dur));
  }
  lib.attach({ scene, lookAt: null, humanoid } as never);
  lib.setCollisionWindowMs(0);
  return { lib, armL };
}

describe('GestureLibrary §2C.18 — calmidle', () => {
  it('thinking : fond calme, aucune relance (hesitating posait la main sur la hanche)', async () => {
    const { lib } = setup(true, true);
    lib.setMood('thinking');
    await tick();
    for (let i = 0; i < 150; i++) lib.update(1 / 30);
    await tick();
    expect(lib.getMoodClipName()).toBe('idle-base');
    expect(lib.getOneshotTag()).toBeNull();
  });

  it('rotation d’attente limitée aux fonds calmes', async () => {
    const { lib } = setup(true, true);
    lib.setMood('idle');
    const seen = new Set<string>();
    for (let i = 0; i < 30 * 120; i++) {
      lib.update(1 / 30);
      if (i % 30 === 0) { await tick(); seen.add(lib.getMoodClipName() ?? ''); }
    }
    for (const c of seen) expect(CALM_IDLE_POOL).toContain(c);
  });

  it('calmidle=0 : thinking garde think (comportement d’avant)', async () => {
    const { lib } = setup(false, false);
    lib.setMood('thinking');
    await tick();
    expect(lib.getMoodClipName()).toBe('think');
  });
});

describe('GestureLibrary §2C.18 — speechfix', () => {
  it('fond de parole calme, geste arrêté et file vidée en fin de parole', async () => {
    const { lib } = setup(true, true);
    lib.setMood('speaking');
    await tick();
    expect(lib.getMoodClipName()).toBe(SPEECH_BACKGROUND_CLIP);
    await lib.play('presenting', { explicit: true, source: 'chat' });
    expect(lib.getOneshotTag()).toBe('presenting');
    lib.setMood('idle');
    expect(lib.getOneshotTag()).toBeNull();
  });

  it(`geste de parole borné à ${SPEECH_ONESHOT_MAX_S} s (gesturing2 dure 20,8 s)`, async () => {
    const { lib } = setup(true, true);
    lib.setMood('speaking');
    await tick();
    await lib.play('gesturing2', { explicit: true, source: 'chat' });
    for (let i = 0; i < 30 * (SPEECH_ONESHOT_MAX_S + 0.5); i++) lib.update(1 / 30);
    expect(lib.getOneshotTag()).toBeNull();
  });

  it('atténuation autour de la pose de repos idle-base (et non de la pose pré-mixer)', async () => {
    const fixed = setup(true, true);
    const before = setup(false, false);
    for (const { lib } of [fixed, before]) {
      lib.setIntensity(0.6);
      lib.setMood('speaking');
      await tick();
    }
    // fond de parole : idle (10°) avec speechfix, gesturing2 (30°) sans ; repos idle-base 10°
    for (let i = 0; i < 60; i++) { fixed.lib.update(1 / 30); before.lib.update(1 / 30); }
    // speechfix : 10 + 0,6 × (10 − 10) = 10° autour du repos ; sans : fond gesturing2, bras plus haut
    // (scène factice sans pose de base : la base pré-mixer est l'image précédente)
    expect(angleOf(fixed.armL)).toBeCloseTo(10, 0);
    expect(angleOf(before.armL)).toBeGreaterThan(15);
  });
});
