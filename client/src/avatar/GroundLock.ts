import * as THREE from 'three';
import type { VRM } from '@pixiv/three-vrm';

/**
 * NEXORA-FIX2 §1.5 — verrouillage des pieds au sol (y = 0.000, dessus de M_Sol).
 *
 * Calibration au chargement, au repos : pour chaque pied, deux offsets
 * (talon = os du pied, pointe = os des orteils) mesurés via
 * SkinnedMesh.getVertexPosition sur le mesh des bottes
 * (Tutricetoigo_stiletto_booties). Chaque frame APRÈS vrm.update, la semelle
 * la plus basse donne la correction de la hauteur racine
 * (vrm.scene.position.y — seul écrivain de ce y, voir applyPoseYaw qui le
 * préserve), lissée (tau 0,08 s), bornée à ±60 mm, inactive si assis.
 */
const BOOT_MESH_HINT = 'stiletto_booties';
/** Constante de lissage (s). */
const SMOOTH_TAU_S = 0.08;
/** Borne de correction (m). */
const CORRECTION_CLAMP_M = 0.06;

export interface GroundLockCalibration {
  calibrated: boolean;
  soleRestY: number;
  heelOffsetL: number;
  toeOffsetL: number;
  heelOffsetR: number;
  toeOffsetR: number;
}

export class GroundLock {
  private vrm: VRM | null = null;
  private sitting = false;
  private calib: GroundLockCalibration = {
    calibrated: false,
    soleRestY: 0,
    heelOffsetL: 0,
    toeOffsetL: 0,
    heelOffsetR: 0,
    toeOffsetR: 0,
  };
  private readonly feetCenter = new THREE.Vector3();
  private readonly tmpV = new THREE.Vector3();

  calibrate(vrm: VRM): void {
    this.vrm = vrm;
    vrm.scene.updateWorldMatrix(true, true);
    const h = vrm.humanoid;
    const footL = h?.getNormalizedBoneNode('leftFoot') ?? null;
    const toesL = h?.getNormalizedBoneNode('leftToes') ?? null;
    const footR = h?.getNormalizedBoneNode('rightFoot') ?? null;
    const toesR = h?.getNormalizedBoneNode('rightToes') ?? null;

    // Mesh des bottes (insensible à la casse, repli : tout mesh skinné).
    let bootMesh: THREE.SkinnedMesh | null = null;
    const skinned: THREE.SkinnedMesh[] = [];
    vrm.scene.traverse((obj) => {
      const mesh = obj as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        skinned.push(mesh);
        if (!bootMesh && (mesh.name || '').toLowerCase().includes(BOOT_MESH_HINT)) {
          bootMesh = mesh;
        }
      }
    });
    const mesh = bootMesh ?? skinned[0] ?? null;
    if (!mesh) return;

    // Balayage des sommets skinnés au repos : minimum global + par pied
    // (séparation gauche/droite par le signe de x autour des hanches).
    const hipsX = h?.getNormalizedBoneNode('hips')?.getWorldPosition(new THREE.Vector3()).x ?? 0;
    const pos = mesh.geometry.getAttribute('position');
    let minAll = Infinity;
    let minL = Infinity;
    let minR = Infinity;
    for (let i = 0; i < pos.count; i++) {
      // getVertexPosition applique le skinning + matrixWorld : déjà en monde.
      mesh.getVertexPosition(i, this.tmpV);
      const y = this.tmpV.y;
      if (y < minAll) minAll = y;
      if (this.tmpV.x >= hipsX) {
        if (y < minL) minL = y;
      } else {
        if (y < minR) minR = y;
      }
    }
    if (!isFinite(minAll)) return;
    if (!isFinite(minL)) minL = minAll;
    if (!isFinite(minR)) minR = minAll;

    const footLY = footL?.getWorldPosition(new THREE.Vector3()).y ?? minL;
    const toesLY = toesL?.getWorldPosition(new THREE.Vector3()).y ?? minL;
    const footRY = footR?.getWorldPosition(new THREE.Vector3()).y ?? minR;
    const toesRY = toesR?.getWorldPosition(new THREE.Vector3()).y ?? minR;
    this.calib = {
      calibrated: true,
      soleRestY: minAll,
      heelOffsetL: footLY - minL,
      toeOffsetL: toesLY - minL,
      heelOffsetR: footRY - minR,
      toeOffsetR: toesRY - minR,
    };
  }

  setSitting(sitting: boolean): void {
    this.sitting = sitting;
  }

  getCalibration(): GroundLockCalibration {
    return { ...this.calib };
  }

  /** Minimum courant de la semelle (monde), estimé depuis les 4 offsets. */
  getLowestSoleY(): number | null {
    const vrm = this.vrm;
    const h = vrm?.humanoid;
    if (!vrm || !h || !this.calib.calibrated) return null;
    vrm.scene.updateWorldMatrix(true, false);
    const y = (name: 'leftFoot' | 'leftToes' | 'rightFoot' | 'rightToes'): number | null => {
      const n = h.getNormalizedBoneNode(name);
      if (!n) return null;
      return n.getWorldPosition(this.tmpV).y;
    };
    const c = this.calib;
    const cands = [
      y('leftFoot') !== null ? (y('leftFoot') as number) - c.heelOffsetL : null,
      y('leftToes') !== null ? (y('leftToes') as number) - c.toeOffsetL : null,
      y('rightFoot') !== null ? (y('rightFoot') as number) - c.heelOffsetR : null,
      y('rightToes') !== null ? (y('rightToes') as number) - c.toeOffsetR : null,
    ].filter((v): v is number => v !== null);
    if (cands.length === 0) return null;
    return Math.min(...cands);
  }

  /** Centre des pieds (x/z des os de pied, y = 0). */
  getFeetCenter(out = new THREE.Vector3()): THREE.Vector3 | null {
    const h = this.vrm?.humanoid;
    if (!h) return null;
    const l = h.getNormalizedBoneNode('leftFoot');
    const r = h.getNormalizedBoneNode('rightFoot');
    if (!l || !r) return null;
    const lp = l.getWorldPosition(new THREE.Vector3());
    const rp = r.getWorldPosition(new THREE.Vector3());
    out.set((lp.x + rp.x) / 2, 0, (lp.z + rp.z) / 2);
    return out;
  }

  getFeetCenterCached(): THREE.Vector3 {
    return this.feetCenter;
  }

  /**
   * À appeler chaque frame APRÈS vrm.update(delta).Corrige
   * vrm.scene.position.y pour ramener la semelle la plus basse à y = 0.
   */
  update(delta: number): void {
    const vrm = this.vrm;
    if (!vrm || !this.calib.calibrated || this.sitting || delta <= 0) return;
    const soleY = this.getLowestSoleY();
    if (soleY === null || !isFinite(soleY)) return;
    // soleY inclut déjà le y racine courant : la cible annule l'écart.
    const targetRootY = THREE.MathUtils.clamp(
      vrm.scene.position.y - soleY,
      -CORRECTION_CLAMP_M,
      CORRECTION_CLAMP_M
    );
    const k = 1 - Math.exp(-delta / SMOOTH_TAU_S);
    vrm.scene.position.y += (targetRootY - vrm.scene.position.y) * k;
    this.getFeetCenter(this.feetCenter);
  }
}
