import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GestureLibrary } from './GestureLibrary.js';

/**
 * NEXORA-FIX2 §2C.2b pt f — ancre de stance, DEUX stances + clip mobile.
 * Stance A (idle-base, ancre) : +150 mm. Stance B (idle, ignorée debout) :
 * -100 mm. Clip mobile (idle2 lower, jamais joué debout) : pieds ±80 mm.
 * Vrai AnimationMixer, SANS stopAllAction.
 * Assertions : pieds constants à ±5 mm (A→B, variante idle, geste #upper,
 * changement PENDANT un geste, retour, cycle 60 s) ; ancre poids 1 debout ;
 * planifiées <= 5.
 */

const DT = 1 / 30;

function constFoot(x: number): THREE.VectorKeyframeTrack {
  return new THREE.VectorKeyframeTrack('foot.position', [0, 1, 2], [x, 0, 0, x, 0, 0, x, 0, 0]);
}

function movingFoot(): THREE.VectorKeyframeTrack {
  const times: number[] = [];
  const values: number[] = [];
  for (let i = 0; i <= 20; i++) {
    times.push(i / 10);
    values.push(0.08 * Math.sin((i / 10) * Math.PI), 0, 0);
  }
  return new THREE.VectorKeyframeTrack('foot.position', times, values);
}

function emptyClip(name: string): THREE.AnimationClip {
  return new THREE.AnimationClip(name, 2.0, []);
}

interface LibInternals {
  startMoodClip: (tag: string, loop: boolean) => Promise<void>;
  anchorAction: THREE.AnimationAction | null;
  ensureAnchor: () => Promise<void>;
}

describe('ancre de stance §2C.2b (Option B)', () => {
  it('pieds cloués sur l\'ancre malgré stances divergentes + clip mobile', async () => {
    const scene = new THREE.Scene();
    const foot = new THREE.Object3D();
    foot.name = 'foot';
    scene.add(foot);
    const lib = new GestureLibrary();
    lib.attach({ scene, lookAt: null, humanoid: null } as never);
    const internals = lib as unknown as LibInternals;
    const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
    clips.set('idle-base#lower', new THREE.AnimationClip('idle-base#lower', 2.0, [constFoot(0.15)]));
    clips.set('idle#upper', emptyClip('idle#upper'));
    clips.set('idle2#upper', emptyClip('idle2#upper'));
    // Stance B (-100 mm) et clip mobile (±80 mm) : jamais joués debout.
    clips.set('idle#lower', new THREE.AnimationClip('idle#lower', 2.0, [constFoot(-0.1)]));
    clips.set('idle2#lower', new THREE.AnimationClip('idle2#lower', 2.0, [movingFoot()]));
    clips.set('point#upper', new THREE.AnimationClip('point#upper', 1.0, []));

    // Ancre (2e essai après attach : le 1er a manqué le cache).
    await internals.ensureAnchor();
    await internals.startMoodClip('idle', true);
    for (let i = 0; i < 30; i++) lib.update(DT);

    const footX = (): number => {
      foot.updateWorldMatrix(true, false);
      return foot.getWorldPosition(new THREE.Vector3()).x * 1000;
    };
    const anchorW = (): number => internals.anchorAction?.getEffectiveWeight() ?? -1;
    expect(anchorW()).toBeCloseTo(1, 2);

    let schedMax = 0;
    const check = (label: string): void => {
      const x = footX();
      schedMax = Math.max(schedMax, lib.getDebugState().scheduledActions);
      expect(x, label).toBeGreaterThan(145);
      expect(x, label).toBeLessThan(155);
      expect(anchorW(), `${label} ancre`).toBeCloseTo(1, 1);
    };

    // 1. Changement d'humeur A -> B (la stance B à -100 mm est ignorée).
    await internals.startMoodClip('idle2', true);
    for (let i = 0; i < 30; i++) {
      lib.update(DT);
      await Promise.resolve();
      check(`A->B f${i}`);
    }
    // 2. Geste #upper.
    expect(await lib.play('point', { explicit: true, source: 'chat' })).toBe(true);
    for (let i = 0; i < 60; i++) {
      lib.update(DT);
      await Promise.resolve();
      check(`geste f${i}`);
    }
    // 3. Changement d'humeur PENDANT un geste + retour.
    expect(await lib.play('point', { explicit: true, source: 'chat' })).toBe(true);
    for (let i = 0; i < 90; i++) {
      if (i === 10) await internals.startMoodClip('idle', true);
      lib.update(DT);
      await Promise.resolve();
      check(`pendant f${i}`);
    }
    // 4. Cycle 60 s simulé (rotations + gestes), échantillonné à 0.5 s.
    const moods = ['idle', 'idle2', 'idle'];
    for (let s = 0; s < 60; s++) {
      if (s % 20 === 0) await internals.startMoodClip(moods[(s / 20) % moods.length], true);
      if (s % 7 === 0) await lib.play('point', { explicit: true, source: 'chat' });
      for (let i = 0; i < 30; i++) lib.update(DT);
      await Promise.resolve();
      check(`cycle s${s}`);
    }
    expect(schedMax).toBeLessThanOrEqual(5);
    lib.detach();
  });
});
