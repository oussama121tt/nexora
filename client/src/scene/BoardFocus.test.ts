// FIX.2b (point 1) — le cadrage du plan tableau est calculé une fois et figé : une silhouette qui varie pendant la
// parole ne fait plus bouger le zoom ni le décalage.
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { BoardFocus } from './BoardFocus.js';

function setup() {
  const camera = new THREE.PerspectiveCamera(32, 1440 / 900, 0.1, 100);
  camera.position.set(0.14, 1.21, 3.49);
  camera.updateMatrixWorld(true);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.3));
  mesh.position.set(0.9, 1.6, -3.13);
  mesh.updateMatrixWorld(true);
  const canvas = { left: 0, top: 0, width: 1440, height: 900 };
  const chat = { left: 964, right: 1424, top: 16, bottom: 884, width: 460, height: 868 };
  return { camera, mesh, canvas, chat };
}

describe('plan tableau : cadrage figé pendant la parole', () => {
  it('silhouette variable pendant la parole : zoom et décalage constants après la transition', () => {
    const { camera, mesh, canvas, chat } = setup();
    const focus = new BoardFocus();
    focus.setActive(true);
    // Première image : tutrice au repos (silhouette de référence).
    focus.update(0.016, camera, canvas, chat, mesh, () => ({ left: 332, right: 681 }), true);
    // Parole : la silhouette bouge (gestes), sans être en pose de repos.
    const samples: Array<{ zoom: number; shift: number; dy: number }> = [];
    for (let i = 0; i < 120; i++) {
      const wobble = 60 * Math.sin(i * 0.7);
      focus.update(0.05, camera, canvas, chat, mesh, () => ({ left: 332 + wobble, right: 681 - wobble * 0.5 }), false);
      const info = focus.getInfo();
      if (info.progress === 1) samples.push({ zoom: info.zoom, shift: info.shift, dy: info.dy });
    }
    expect(samples.length).toBeGreaterThan(50);
    const first = samples[0];
    for (const s of samples) {
      expect(Math.abs(s.zoom - first.zoom) / first.zoom).toBeLessThan(0.005);
      expect(Math.abs(s.shift - first.shift)).toBeLessThan(0.5);
      expect(Math.abs(s.dy - first.dy)).toBeLessThan(0.5);
    }
    // Un seul calcul du cadrage pour toute l'entrée dans le plan.
    expect(focus.getInfo().plans).toBe(1);
  });

  it('nouveau tableau : le cadrage est recalculé (un calcul de plus), puis figé à nouveau', () => {
    const { camera, mesh, canvas, chat } = setup();
    const focus = new BoardFocus();
    focus.setActive(true);
    for (let i = 0; i < 30; i++) focus.update(0.05, camera, canvas, chat, mesh, () => ({ left: 332, right: 681 }), true);
    expect(focus.getInfo().plans).toBe(1);
    focus.setActive(true);
    focus.update(0.05, camera, canvas, chat, mesh, () => ({ left: 332, right: 681 }), true);
    expect(focus.getInfo().plans).toBe(2);
  });

  it('retour au cadrage normal : la caméra est restaurée exactement', () => {
    const { camera, mesh, canvas, chat } = setup();
    const fov0 = camera.fov;
    const focus = new BoardFocus();
    focus.setActive(true);
    for (let i = 0; i < 30; i++) focus.update(0.05, camera, canvas, chat, mesh, () => ({ left: 332, right: 681 }), true);
    expect(focus.getInfo().zoom).toBeGreaterThanOrEqual(1);
    focus.setActive(false);
    for (let i = 0; i < 30; i++) focus.update(0.05, camera, canvas, chat, mesh, () => ({ left: 332, right: 681 }), true);
    expect(camera.fov).toBeCloseTo(fov0, 9);
    expect(focus.isEngaged()).toBe(false);
  });
});
