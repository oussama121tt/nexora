import * as THREE from 'three';
import { describe, expect, it, afterEach } from 'vitest';
import { addRoomTrims, room3dEnabled } from './RoomTrim.js';

function fakeRoom() {
  const root = new THREE.Group();
  const sol = new THREE.Mesh(new THREE.BoxGeometry(16, 0.1, 14.2), new THREE.MeshStandardMaterial({ name: 'Sol', color: 0x999999 }));
  const mur = new THREE.Mesh(new THREE.BoxGeometry(16, 3.6, 14), new THREE.MeshStandardMaterial({ name: 'Mur', color: 0xffffff }));
  root.add(sol, mur);
  return { root, sol, mur };
}

function triangles(objs: THREE.Object3D[]): number {
  let n = 0;
  for (const o of objs) {
    const m = o as THREE.Mesh;
    const g = m.geometry;
    n += (g.index ? g.index.count : g.attributes.position.count) / 3;
  }
  return n;
}

describe('RoomTrim — salle plus 3D sans asset (§2C.23 étape 2)', () => {
  afterEach(() => {
    // rien à restaurer : chaque test construit sa salle
  });

  it('ajoute 4 bandes de corniche et 4 barres de cadre, sans changer les autres matériaux', () => {
    const { root, mur } = fakeRoom();
    const murMat = mur.material;
    const added = addRoomTrims(root);
    expect(added.filter((o) => o.name === 'RoomTrim_cornice')).toHaveLength(4);
    expect(added.filter((o) => o.name === 'RoomTrim_cadre')).toHaveLength(4);
    expect(mur.material).toBe(murMat);
    expect(root.children.length).toBe(2 + added.length);
  });

  it('remplace le matériau « Sol » par un clone (le sol original n’est pas modifié)', () => {
    const { root, sol } = fakeRoom();
    const original = sol.material;
    addRoomTrims(root);
    expect(sol.material).not.toBe(original);
    expect((sol.material as THREE.Material).name).toBe('Sol');
    expect((original as THREE.MeshStandardMaterial).roughness).toBe(1);
  });

  it('reste dans le budget : moins de 20 000 triangles ajoutés', () => {
    const { root } = fakeRoom();
    const added = addRoomTrims(root);
    expect(triangles(added)).toBeLessThanOrEqual(20000);
    expect(triangles(added)).toBeLessThan(200);
  });

  it('les pièces ajoutées reçoivent les ombres et ne les projettent pas (cornice)', () => {
    const { root } = fakeRoom();
    const added = addRoomTrims(root);
    for (const o of added.filter((x) => x.name === 'RoomTrim_cornice')) {
      expect(o.castShadow).toBe(false);
      expect(o.receiveShadow).toBe(true);
    }
  });

  it('interrupteur ?room3d : actif par défaut, désactivé par ?room3d=0', () => {
    const original = window.location.search;
    try {
      window.history.replaceState(null, '', '/');
      expect(room3dEnabled()).toBe(true);
      window.history.replaceState(null, '', '/?room3d=0');
      expect(room3dEnabled()).toBe(false);
      window.history.replaceState(null, '', '/?room3d=1');
      expect(room3dEnabled()).toBe(true);
    } finally {
      window.history.replaceState(null, '', original || '/');
    }
  });
});
