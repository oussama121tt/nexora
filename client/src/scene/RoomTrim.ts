/**
 * NEXORA-FIX2 §2C.23 (étape 2) — salle plus 3D, sans nouvel asset (`?room3d=0|1`, défaut 1).
 *
 * Ajouts générés en code, sur la salle GLB déjà chargée (aucun fichier modifié) :
 *  - corniche claire en haut des murs (volume de bord, la salle ne paraît plus plate) ;
 *  - cadre du tableau en relief (barres saillantes devant le tableau) ;
 *  - matière de sol procédurale : lames discrètes et grain, couleur et rugosité variées.
 * Le mobilier n'est pas ajouté : le GLB contient déjà les bureaux d'élèves, le bureau de la
 * tutrice, les casiers et les chaises (inventaire 2C.23), un second jeu serait redondant.
 * Ombres : les pièces ajoutées portent des ombres (reçues) mais n'en projettent pas.
 */
import * as THREE from 'three';
import { readSwitchFromLocation } from '../utils/urlSwitch.js';

export const ROOM3D_ENABLED_DEFAULT = true;

/** Matériau du sol du GLB (nom exact dans salle_classe.glb). */
const FLOOR_MATERIAL = 'Sol';
/** Tableau (plan d'écriture) du GLB : centre et taille, mètres. */
const BOARD = { x: 0.9, y: 1.6, z: -3.18, w: 5.0, h: 1.3 };
const TRIM_COLOR = '#E9EEF5';
const FRAME_COLOR = '#0A1D47';

export function room3dEnabled(): boolean {
  return readSwitchFromLocation('room3d', ROOM3D_ENABLED_DEFAULT);
}

/** Texture de sol (lames + grain) générée en mémoire ; null hors navigateur (tests). */
export function makeFloorCanvasTexture(kind: 'color' | 'rough'): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // Déterministe (graine fixe) : même motif à chaque chargement.
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  if (kind === 'color') {
    ctx.fillStyle = '#D9DEE6';
    ctx.fillRect(0, 0, size, size);
    // lames : bandes de teinte légèrement variée, séparées par un trait discret
    for (let y = 0; y < size; y += 32) {
      const tint = 0.94 + rnd() * 0.08;
      ctx.fillStyle = `rgb(${Math.round(217 * tint)},${Math.round(222 * tint)},${Math.round(230 * tint)})`;
      ctx.fillRect(0, y, size, 32);
      ctx.fillStyle = 'rgba(70,80,96,0.16)';
      ctx.fillRect(0, y, size, 1);
    }
    // joints de lames décalés
    for (let y = 0; y < size; y += 32) {
      const x = rnd() * size;
      ctx.fillStyle = 'rgba(70,80,96,0.12)';
      ctx.fillRect(x, y, 1, 32);
    }
  } else {
    ctx.fillStyle = 'rgb(200,200,200)';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 2600; i++) {
      const v = 150 + Math.floor(rnd() * 90);
      ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
      ctx.fillRect(rnd() * size, rnd() * size, 2, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  if (kind === 'color') tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Ajoute corniche, cadre et matière de sol au groupe de la salle. Retourne les objets ajoutés. */
export function addRoomTrims(roomGroup: THREE.Object3D): THREE.Object3D[] {
  const added: THREE.Object3D[] = [];
  const trimMat = new THREE.MeshStandardMaterial({ color: TRIM_COLOR, roughness: 0.6, metalness: 0 });
  const frameMat = new THREE.MeshStandardMaterial({ color: FRAME_COLOR, roughness: 0.5, metalness: 0 });

  // 1. Sol : matière procédurale (couleur et rugosité variées), sans toucher aux autres matériaux.
  roomGroup.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
    if ((mesh.material.name || '') !== FLOOR_MATERIAL) return;
    const mat = mesh.material.clone();
    mat.map = makeFloorCanvasTexture('color');
    mat.roughnessMap = makeFloorCanvasTexture('rough');
    mat.roughness = 0.9;
    mat.needsUpdate = true;
    mesh.material = mat;
  });

  // 2. Corniche : bandes en haut des murs (y ≈ 3,52 m, plafond à 3,6 m), trois murs visibles.
  const cornice = (w: number, d: number, x: number, z: number, rotY = 0) => {
    const g = new THREE.BoxGeometry(w, 0.08, d);
    const m = new THREE.Mesh(g, trimMat);
    m.position.set(x, 3.52, z);
    m.rotation.y = rotY;
    m.castShadow = false;
    m.receiveShadow = true;
    m.name = 'RoomTrim_cornice';
    added.push(m);
  };
  cornice(16, 0.06, 0, -3.13);      // mur du tableau
  cornice(16, 0.06, 0, 10.93);      // mur du fond
  cornice(14.2, 0.06, -7.93, 3.9, Math.PI / 2); // mur vitré (gauche)
  cornice(14.2, 0.06, 7.93, 3.9, Math.PI / 2);  // mur droit

  // 3. Cadre du tableau en relief : quatre barres saillantes devant le tableau.
  const z = BOARD.z + 0.06;
  const bw = 0.1;
  const bars: Array<[number, number, number, number]> = [
    [BOARD.x, BOARD.y + BOARD.h / 2 + bw / 2, BOARD.w + 2 * bw, bw],
    [BOARD.x, BOARD.y - BOARD.h / 2 - bw / 2, BOARD.w + 2 * bw, bw],
    [BOARD.x - BOARD.w / 2 - bw / 2, BOARD.y, bw, BOARD.h],
    [BOARD.x + BOARD.w / 2 + bw / 2, BOARD.y, bw, BOARD.h],
  ];
  for (const [x, y, w, h] of bars) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), frameMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = 'RoomTrim_cadre';
    added.push(m);
  }

  for (const o of added) roomGroup.add(o);
  return added;
}
