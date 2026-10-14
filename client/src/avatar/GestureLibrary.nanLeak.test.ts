import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { invalidateMixerBindings, MIXER_CACHE_SENTINEL } from './GestureLibrary.js';

/**
 * NEXORA-FIX2 §2C.8 ÉTAPE 1b — fuite NaN du remplissage accu (hypothèse
 * utilisateur, onglet masqué : matrixWorld/lookAt NaN).
 * Mécanisme suspecté (three 0.163) : AnimationAction._update n'accumule
 * que si poids > 0, mais AnimationMixer.update appelle apply() sur TOUTES
 * les liaisons actives. Une liaison ACTIVE à poids 0 (action activée à
 * poids nul) n'accumule rien : apply() mélange accu(rempli) avec l'original
 * via _mixBufferRegion (NaN * 0 reste NaN pour _lerp/_slerp) puis, comme
 * accu0 !== accu1 (NaN !== NaN), écrit NaN dans le graphe de scène.
 * Protocole : VRAI AnimationMixer, 1 action à poids 1 (position constante)
 * + 1 action ACTIVÉE À POIDS 0 sur pistes position + scale (numérique,
 * _lerp) + quaternion (_slerp), invalidate avant chaque update.
 * Question 1b : fuite NaN reproduite OUI (valeurs NaN avec sentinelle NaN)
 * ou NON. §2a : avec MIXER_CACHE_SENTINEL (1e30), tout doit rester fini.
 */

const DT = 1 / 30;

function finiteValues(o: THREE.Object3D): number[] {
  return [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w, o.scale.x, o.scale.y, o.scale.z];
}

function setup(): { mixer: THREE.AnimationMixer; held: THREE.Object3D; zero: THREE.Object3D } {
  const scene = new THREE.Scene();
  const held = new THREE.Object3D();
  held.name = 'held';
  const zero = new THREE.Object3D();
  zero.name = 'zero';
  scene.add(held, zero);
  const mixer = new THREE.AnimationMixer(scene);
  // Action à poids 1 : position constante (ne doit jamais bouger).
  const heldClip = new THREE.AnimationClip('held', 2.0, [
    new THREE.VectorKeyframeTrack('held.position', [0, 1, 2], [0.5, 0, 0, 0.5, 0, 0, 0.5, 0, 0]),
  ]);
  const heldAction = mixer.clipAction(heldClip);
  heldAction.setEffectiveWeight(1);
  heldAction.play();
  // Action ACTIVÉE À POIDS 0 : pistes position + scale + quaternion.
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 4);
  const zeroClip = new THREE.AnimationClip('zero', 2.0, [
    new THREE.VectorKeyframeTrack('zero.position', [0, 1, 2], [9, 9, 9, 9, 9, 9, 9, 9, 9]),
    new THREE.VectorKeyframeTrack('zero.scale', [0, 1, 2], [7, 7, 7, 7, 7, 7, 7, 7, 7]),
    new THREE.QuaternionKeyframeTrack('zero.quaternion', [0, 1, 2], [q.x, q.y, q.z, q.w, q.x, q.y, q.z, q.w, q.x, q.y, q.z, q.w]),
  ]);
  const zeroAction = mixer.clipAction(zeroClip);
  zeroAction.setEffectiveWeight(0);
  zeroAction.play();
  expect(zeroAction.isScheduled()).toBe(true);
  return { mixer, held, zero };
}

describe('GestureLibrary §2C.8 (fuite NaN, ÉTAPE 1b)', () => {
  it('1b : avec sentinelle NaN (§2C.4b), une liaison active à poids 0 écrit NaN — fuite reproduite OUI/NON', () => {
    const { mixer, zero } = setup();
    let sawNaN = false;
    for (let f = 0; f < 30; f++) {
      invalidateMixerBindings(mixer, NaN);
      mixer.update(DT);
      if (!finiteValues(zero).every(isFinite)) sawNaN = true;
    }
    // Verdict 1b : si ce expect échoue (pas de NaN), la fuite est NON reproduite.
    expect(sawNaN, 'fuite NaN reproduite avec sentinelle NaN (attendu OUI)').toBe(true);
  });

  it('2a : avec MIXER_CACHE_SENTINEL (1e30), toutes les valeurs liées restent finies', () => {
    expect(MIXER_CACHE_SENTINEL).toBe(1e30);
    const { mixer, held, zero } = setup();
    for (let f = 0; f < 60; f++) {
      invalidateMixerBindings(mixer, MIXER_CACHE_SENTINEL);
      mixer.update(DT);
      for (const v of finiteValues(zero)) expect(Number.isFinite(v), `zero frame ${f}`).toBe(true);
      for (const v of finiteValues(held)) expect(Number.isFinite(v), `held frame ${f}`).toBe(true);
      // La pose tenue à poids 1 reste appliquée (correctif 2C.4b préservé).
      expect(held.position.x, `held x frame ${f}`).toBeCloseTo(0.5, 5);
    }
    // La liaison à poids 0 n'a jamais écrasé le repos (ni NaN ni 9/7).
    expect(zero.position.x).toBeCloseTo(0, 5);
    expect(zero.scale.x).toBeCloseTo(1, 5);
  });
});
