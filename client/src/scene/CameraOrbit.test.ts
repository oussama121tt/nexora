import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CameraOrbit, RECENTER_SECONDS } from './CameraOrbit.js';

function setup() {
  const camera = new THREE.PerspectiveCamera(32, 1.5, 0.1, 100);
  camera.position.set(0.1, 1.2, 3.5);
  const controls = { target: new THREE.Vector3(0, 1.25, 0) };
  const room = { setParallaxPaused: vi.fn(), setCameraBasePosition: vi.fn() };
  const orbit = new CameraOrbit(camera, controls, room);
  const framedPos = new THREE.Vector3(0.1, 1.2, 3.5);
  const framedTarget = new THREE.Vector3(0, 1.25, 0);
  orbit.setFramedPose(framedPos, framedTarget);
  return { camera, controls, room, orbit, framedPos, framedTarget };
}

describe('CameraOrbit — suspension du parallaxe (§2C.23)', () => {
  it('démarre en parallaxe, sans geste utilisateur', () => {
    const { orbit, room } = setup();
    expect(orbit.isManual()).toBe(false);
    expect(room.setParallaxPaused).not.toHaveBeenCalled();
  });

  it('premier geste : parallaxe suspendu une seule fois, même après plusieurs gestes', () => {
    const { orbit, room } = setup();
    orbit.noteUserInteraction();
    orbit.noteUserInteraction();
    orbit.noteUserInteraction();
    expect(orbit.isManual()).toBe(true);
    expect(room.setParallaxPaused).toHaveBeenCalledTimes(1);
    expect(room.setParallaxPaused).toHaveBeenCalledWith(true);
  });

  it('reste suspendu : update sans recentrage ne reprend pas le parallaxe', () => {
    const { orbit, room } = setup();
    orbit.noteUserInteraction();
    for (let i = 0; i < 100; i++) orbit.update(1 / 30);
    expect(orbit.isManual()).toBe(true);
    expect(room.setParallaxPaused).not.toHaveBeenCalledWith(false);
  });
});

describe('CameraOrbit — recentrage (§2C.23)', () => {
  it('recentrer sans geste préalable ne fait rien', () => {
    const { orbit, camera } = setup();
    camera.position.set(2, 1, 1);
    orbit.recenter();
    expect(orbit.isRecentering()).toBe(false);
    expect(camera.position.x).toBe(2);
  });

  it('retour en RECENTER_SECONDS à la pose cadrée, puis parallaxe repris sur la même base', () => {
    const { orbit, camera, controls, room, framedPos, framedTarget } = setup();
    orbit.noteUserInteraction();
    camera.position.set(3, 2.2, -1);
    controls.target.set(1, 0.5, 0);
    orbit.recenter();
    expect(orbit.isRecentering()).toBe(true);
    orbit.update(RECENTER_SECONDS / 2);
    expect(camera.position.x).toBeLessThan(3);
    expect(camera.position.x).toBeGreaterThan(framedPos.x);
    orbit.update(RECENTER_SECONDS);
    expect(orbit.isRecentering()).toBe(false);
    expect(camera.position.distanceTo(framedPos)).toBeLessThan(1e-9);
    expect(controls.target.distanceTo(framedTarget)).toBeLessThan(1e-9);
    expect(orbit.isManual()).toBe(false);
    expect(room.setParallaxPaused).toHaveBeenLastCalledWith(false);
    expect(room.setCameraBasePosition).toHaveBeenLastCalledWith(framedPos);
  });

  it('un nouveau geste pendant le retour l’annule et laisse la caméra à l’utilisateur', () => {
    const { orbit, camera } = setup();
    orbit.noteUserInteraction();
    camera.position.set(3, 2.2, -1);
    orbit.recenter();
    orbit.update(0.2);
    const stopped = camera.position.clone();
    orbit.noteUserInteraction();
    expect(orbit.isRecentering()).toBe(false);
    orbit.update(1);
    expect(camera.position.distanceTo(stopped)).toBeLessThan(1e-12);
  });
});

describe('CameraOrbit — changement de plan (§2C.23)', () => {
  it('resume immédiat : base = pose cadrée, parallaxe repris, plus de geste en cours', () => {
    const { orbit, room, framedPos } = setup();
    orbit.noteUserInteraction();
    orbit.resume();
    expect(orbit.isManual()).toBe(false);
    expect(room.setCameraBasePosition).toHaveBeenLastCalledWith(framedPos);
    expect(room.setParallaxPaused).toHaveBeenLastCalledWith(false);
  });

  it('la pose cadrée est copiée (modifier la source ne déplace pas la référence)', () => {
    const { orbit, camera, framedPos } = setup();
    orbit.noteUserInteraction();
    framedPos.set(9, 9, 9);
    camera.position.set(3, 2.2, -1);
    orbit.recenter();
    orbit.update(RECENTER_SECONDS);
    expect(camera.position.x).toBeCloseTo(0.1, 9);
  });
});
