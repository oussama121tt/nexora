import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GestureLibrary } from './GestureLibrary.js';

/**
 * NEXORA-FIX2 §2C.4b — non-régression du scintillement 1 frame.
 * Cause : PropertyMixer.apply() ne fait binding.setValue() que si
 * l'accumulateur diffère de la frame précédente ; applyRestPoseBase() écrit
 * la pose de repos HORS mixer à chaque frame. Sur une pose tenue (clés
 * constantes identiques), le mixer n'écrit pas et le repos reste visible
 * 1 frame (bras qui claque, ex. well-done 17/19/23/35).
 * Protocole : vrai AnimationMixer (via GestureLibrary), clip à clés
 * constantes + os réinitialisé de l'extérieur AVANT chaque update (comme
 * applyRestPoseBase). Assertion : la valeur du clip est présente à CHAQUE
 * frame. Le test ÉCHOUE sans invalidateMixerCache (le repos persiste).
 */

const DT = 1 / 30;

function heldQuatZ(deg: number): [number, number, number, number] {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(deg));
  return [q.x, q.y, q.z, q.w];
}

function elevationOf(node: THREE.Object3D): number {
  const w = Math.min(1, Math.abs(node.quaternion.w));
  return 2 * THREE.MathUtils.radToDeg(Math.acos(w));
}

describe('GestureLibrary §2C.4b (scintillement pose tenue)', () => {
  it('pose de bras tenue : valeur du clip présente à chaque frame malgré reset externe', async () => {
    const scene = new THREE.Scene();
    const armL = new THREE.Object3D();
    armL.name = 'armL';
    scene.add(armL);
    const lib = new GestureLibrary();
    lib.attach({ scene, lookAt: null, humanoid: null } as never);
    lib.setCollisionWindowMs(0);
    const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
    // Clés constantes identiques (pose tenue) sur 2 s.
    const held = heldQuatZ(45);
    const track = new THREE.QuaternionKeyframeTrack('armL.quaternion', [0, 2.5, 5], [...held, ...held, ...held]);
    clips.set('point#upper', new THREE.AnimationClip('point#upper', 5.0, [track]));
    clips.set('idle#upper', new THREE.AnimationClip('idle#upper', 2.0, []));
    clips.set('idle-base#lower', new THREE.AnimationClip('idle-base#lower', 2.0, []));

    const internals = lib as unknown as { ensureAnchor: () => Promise<void> };
    await internals.ensureAnchor();
    expect(await lib.play('point', { explicit: true, source: 'debug' })).toBe(true);
    // 90 frames : reset externe (repos) AVANT chaque update, comme applyRestPoseBase.
    // Les 15 premières frames couvrent le fondu d'entrée (0.32 s) : non assertées.
    for (let f = 0; f < 90; f++) {
      armL.quaternion.identity();
      lib.update(DT);
      await Promise.resolve();
      if (f < 15) continue;
      const elev = elevationOf(armL);
      // Sans le correctif, le mixer saute setValue (accu inchangé) et le
      // repos (0°) reste : élévation ~0 au lieu de ~45°.
      expect(elev, `frame ${f}`).toBeGreaterThan(40);
      expect(elev, `frame ${f}`).toBeLessThan(50);
    }
    lib.detach();
  });

  it('pose de jambes tenue (ancre) : stance présente à chaque frame malgré reset externe', async () => {
    const scene = new THREE.Scene();
    const foot = new THREE.Object3D();
    foot.name = 'foot';
    scene.add(foot);
    const lib = new GestureLibrary();
    lib.attach({ scene, lookAt: null, humanoid: null } as never);
    lib.setCollisionWindowMs(0);
    const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
    const X = 0.15;
    const track = new THREE.VectorKeyframeTrack('foot.position', [0, 1, 2], [X, 0, 0, X, 0, 0, X, 0, 0]);
    clips.set('idle-base#lower', new THREE.AnimationClip('idle-base#lower', 2.0, [track]));
    clips.set('idle#upper', new THREE.AnimationClip('idle#upper', 2.0, []));

    const internals = lib as unknown as { ensureAnchor: () => Promise<void> };
    await internals.ensureAnchor();
    for (let i = 0; i < 10; i++) lib.update(DT);
    // 60 frames : reset externe (repos x=0) AVANT chaque update.
    for (let f = 0; f < 60; f++) {
      foot.position.set(0, 0, 0);
      lib.update(DT);
      await Promise.resolve();
      const x = foot.position.x * 1000;
      expect(x, `jambe frame ${f}`).toBeGreaterThan(145);
      expect(x, `jambe frame ${f}`).toBeLessThan(155);
    }
    lib.detach();
  });
});
