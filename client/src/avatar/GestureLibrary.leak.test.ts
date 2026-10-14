import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GestureLibrary } from './GestureLibrary.js';

/**
 * NEXORA-FIX2 §2.2 — non-régression de la fuite C1.
 * Scène factice (aucun .vrma, aucun fetch) : un bras « armL » + 4 clips
 * injectés (point-right lève le bras à 80°, nod/agree le laissent au repos,
 * idle vide en fond). Après 50 gestes enchaînés : scheduledActions <= 3 et
 * le pic du bras sur point-right à la 40e lecture est à < 3° de la 1re
 * (avec la fuite, les gestes finis restaient planifiés à poids 1 et
 * diluaient le mélange).
 */

function quatZ(deg: number): [number, number, number, number] {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(deg));
  return [q.x, q.y, q.z, q.w];
}

function armClip(tag: string, peakDeg: number): THREE.AnimationClip {
  const track = new THREE.QuaternionKeyframeTrack('armL.quaternion', [0, 0.5, 1.0], [
    ...quatZ(0), ...quatZ(peakDeg), ...quatZ(peakDeg),
  ]);
  const clip = new THREE.AnimationClip(tag, 1.0, [track]);
  clip.name = tag;
  return clip;
}

function elevationOf(node: THREE.Object3D): number {
  const w = Math.min(1, Math.abs(node.quaternion.w));
  return 2 * THREE.MathUtils.radToDeg(Math.acos(w));
}

async function stepPlay(lib: GestureLibrary, armL: THREE.Object3D, tag: string): Promise<number> {
  const ok = await lib.play(tag, { explicit: true, source: 'chat' });
  expect(ok).toBe(true);
  let peak = 0;
  for (let i = 0; i < 60; i++) {
    lib.update(1 / 30);
    peak = Math.max(peak, elevationOf(armL));
  }
  return peak;
}

describe('GestureLibrary §2.2 (fuite C1)', () => {
  it('50 gestes : scheduledActions <= 3 et pic point-right stable à 3°', async () => {
    const scene = new THREE.Scene();
    const armL = new THREE.Object3D();
    armL.name = 'armL';
    scene.add(armL);
    const fakeVrm = { scene, lookAt: null, humanoid: null };

    const lib = new GestureLibrary();
    lib.attach(fakeVrm as never);
    // Balayage rapide : fenêtre anti-collision à 0 (test dédié §2B.5 à part).
    lib.setCollisionWindowMs(0);
    // §2B.1 : play() charge la variante « haut du corps » (tag#upper).
    const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
    clips.set('idle', new THREE.AnimationClip('idle', 2.0, []));
    clips.set('point-right#upper', armClip('point-right#upper', 80));
    clips.set('nod#upper', armClip('nod#upper', 0));
    clips.set('agree#upper', armClip('agree#upper', 0));
    lib.setMood('idle');
    // Laisse le fond démarrer (hors course avec le 1er geste).
    await new Promise((r) => setTimeout(r, 50));
    lib.update(1 / 30);

    const cycle = ['point-right', 'nod', 'agree'];
    let firstPeak = -1;
    let fortiethPeak = -1;
    for (let n = 1; n <= 50; n++) {
      const tag = cycle[(n - 1) % cycle.length];
      const peak = await stepPlay(lib, armL, tag);
      if (n === 1) firstPeak = peak;
      if (n === 40) fortiethPeak = peak;
    }

    const state = lib.getDebugState();
    expect(state.scheduledActions).toBeLessThanOrEqual(3);
    expect(firstPeak).toBeGreaterThan(70);
    expect(Math.abs(fortiethPeak - firstPeak)).toBeLessThan(3);
    lib.detach();
  });

  it('les clips BLOQUÉS ne jouent pas pour source = chat (applause inclus)', async () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.Object3D());
    const lib = new GestureLibrary();
    lib.attach({ scene, lookAt: null, humanoid: null } as never);
    // Clip injecté (aucun fetch) : la politique §2.3 tranche avant tout chargement.
    (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips.set(
      'thumbs-up', new THREE.AnimationClip('thumbs-up', 1.0, [])
    );
    // thumbs-up/applause existent au catalogue mais sont BLOQUÉS §2.3.
    expect(await lib.play('thumbs-up', { explicit: true, source: 'chat' })).toBe(false);
    expect(await lib.play('applause', { explicit: true, source: 'chat' })).toBe(false);
    expect(await lib.play('thumbs-up', { explicit: true, source: 'debug' })).toBe(true);
    lib.detach();
  });

  it('densité §2C.3 : gaps 3.0 director / 1.5 LLM, tableau prioritaire', async () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.Object3D());
    const lib = new GestureLibrary();
    lib.attach({ scene, lookAt: null, humanoid: null } as never);
    const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
    for (const t of ['nod', 'agree', 'greet', 'point-board']) {
      clips.set(`${t}#upper`, new THREE.AnimationClip(`${t}#upper`, 1.0, []));
    }
    // Gaps par défaut (pas d'override) : LLM 1.5 s.
    expect(await lib.play('nod', { explicit: true, source: 'chat', via: 'llm' })).toBe(true);
    // < 1.5 s après : file d'attente (accepté, pas joué).
    expect(await lib.play('agree', { explicit: true, source: 'chat', via: 'llm' })).toBe(true);
    expect(await lib.play('greet', { explicit: true, source: 'chat', via: 'llm' })).toBe(true);
    expect(lib.getDebugState().oneshot).toBe('nod');
    // Tableau prioritaire : démarre aussitôt malgré la file.
    expect(await lib.play('point-board', { explicit: true, source: 'chat', via: 'llm' })).toBe(true);
    expect(lib.getDebugState().oneshot).toBe('point-board');
    lib.detach();
  });

  it('scénario 8 déclenchements §2C.3 : intervalles >= gaps, file latest-wins', async () => {
    const scene = new THREE.Scene();
    scene.add(new THREE.Object3D());
    const lib = new GestureLibrary();
    lib.attach({ scene, lookAt: null, humanoid: null } as never);
    const clips = (lib as unknown as { clips: Map<string, THREE.AnimationClip> }).clips;
    for (const t of ['hello', 'encouraging', 'gesturing2', 'point-board', 'presenting']) {
      clips.set(`${t}#upper`, new THREE.AnimationClip(`${t}#upper`, 2.0, []));
    }
    // Réponse réelle de 16 s : 8 déclenchements à 1.2-1.8 s d'intervalle.
    const triggers: Array<{ dt: number; tag: string; via: 'llm' | 'director' }> = [
      { dt: 0.0, tag: 'hello', via: 'llm' },
      { dt: 1.4, tag: 'encouraging', via: 'llm' },
      { dt: 2.6, tag: 'gesturing2', via: 'director' },
      { dt: 4.0, tag: 'point-board', via: 'llm' },
      { dt: 5.2, tag: 'encouraging', via: 'llm' },
      { dt: 6.8, tag: 'gesturing2', via: 'director' },
      { dt: 8.2, tag: 'presenting', via: 'llm' },
      { dt: 9.8, tag: 'gesturing2', via: 'director' },
    ];
    const starts: Array<{ t: number; tag: string }> = [];
    let lastSeen: string | null = null;
    let now = 0;
    const advanceTo = async (t: number): Promise<void> => {
      while (now < t - 1e-9) {
        lib.update(1 / 30);
        await Promise.resolve();
        now += 1 / 30;
        const cur = lib.getDebugState().oneshot;
        if (cur !== lastSeen) {
          lastSeen = cur;
          if (cur) starts.push({ t: Math.round(now * 100) / 100, tag: cur });
        }
      }
    };
    for (const tr of triggers) {
      await advanceTo(tr.dt);
      await lib.play(tr.tag, { explicit: true, source: 'chat', via: tr.via });
    }
    await advanceTo(16);
    // Propriétés du garde-fou : intervalles entre départs non-tableau >= 1.5 s,
    // beats director >= 3.0 s entre eux, tableau immédiat.
    const boardStarts = starts.filter((s) => s.tag === 'point-board');
    expect(boardStarts.length).toBe(1);
    expect(boardStarts[0].t).toBeLessThan(4.5);
    const directorStarts = starts.filter((s) => s.tag === 'gesturing2');
    for (let i = 1; i < directorStarts.length; i++) {
      expect(directorStarts[i].t - directorStarts[i - 1].t).toBeGreaterThanOrEqual(2.99);
    }
    for (let i = 1; i < starts.length; i++) {
      if (starts[i].tag === 'point-board') continue; // priorité tableau
      expect(starts[i].t - starts[i - 1].t).toBeGreaterThanOrEqual(1.49);
    }
    // Densité : au plus ~1 geste / 3 s en moyenne (file latest-wins écrase).
    expect(starts.length).toBeLessThanOrEqual(7);
    lib.detach();
  });

  it('getTierOf : hello-hand = B, agree = A, danse-macabre = unknown', () => {
    const lib = new GestureLibrary();
    expect(lib.getTierOf('hello-hand')).toBe('B');
    expect(lib.getTierOf('agree')).toBe('A');
    expect(lib.getTierOf('applause')).toBe('blocked');
    expect(lib.getTierOf('danse-macabre')).toBe('unknown');
  });
});
