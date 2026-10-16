/**
 * NEXORA-FIX2 §2C.15 — retouches de repos, chacune derrière un interrupteur
 * (`?eyewide=`, `?stance=`, `?elbow=` ; 0 = comportement d'avant) :
 * - yeux : eyeWideLeft/Right (ouvre la paupière sans lever les sourcils) ;
 * - jambes : rapprochement des cuisses (adduction) debout, pieds compensés ;
 * - coudes : flexion de repos de l'avant-bras en idle et à l'écoute.
 * Les rotations d'os sont posées APRÈS le mixer et les limiteurs, AVANT
 * vrm.update, et retirées au début de l'image suivante (aucune accumulation).
 */
import * as THREE from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm-core';

export const EYEWIDE_REST = 0.2;
export const EYEWIDE_ACTIVE = 0.1;
/** Fondu des yeux : ≈ 95 % en 0,5 s. */
export const EYEWIDE_RATE = 6;
export const STANCE_ADDUCTION_DEG = 6;
export const ELBOW_REST_FLEX_DEG = 17;
/** Vitesse maximale ajoutée par les retouches d'os (°/s), comme le limiteur de posture. */
export const TWEAK_MAX_SPEED_DEG_S = 18;

/** Clips de repos (idle et écoute) où la flexion des coudes est permise. */
export const REST_MOOD_CLIPS: readonly string[] = ['idle-base', 'idle', 'happy-idle'];

/** Poids eyeWide visé : repos 0,2, parole ou geste 0,1. */
export function eyeWideTarget(resting: boolean): number {
  return resting ? EYEWIDE_REST : EYEWIDE_ACTIVE;
}

/** Poids appliqué : nul pendant un clignement (l'œil se ferme complètement). */
export function eyeWideApplied(weight: number, blink: number): number {
  return weight * (1 - Math.min(1, Math.max(0, blink)));
}

/** Rapproche `current` de `target` à vitesse bornée (`maxRate` par seconde). */
export function approachLinear(current: number, target: number, maxRate: number, delta: number): number {
  const step = maxRate * Math.max(0, delta);
  if (Math.abs(target - current) <= step) return target;
  return current + Math.sign(target - current) * step;
}

/** Flexion des coudes active : clip de repos, aucun geste, debout. */
export function elbowRestActive(moodClip: string | null, oneshotTag: string | null, sitting: boolean): boolean {
  return !sitting && oneshotTag === null && moodClip !== null && REST_MOOD_CLIPS.includes(moodClip);
}

type Humanoid = { getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null };

/** Rotations d'os ajoutées (sauvegarde puis restauration à l'image suivante). */
export class BoneTweaks {
  private saved: Array<[THREE.Object3D, THREE.Quaternion]> = [];
  private savedPos: Array<[THREE.Object3D, THREE.Vector3]> = [];
  private readonly q = new THREE.Quaternion();
  private readonly pw = new THREE.Quaternion();

  /**
   * Rend aux os leur valeur d'avant la dernière application (ordre inverse :
   * un os retouché plusieurs fois dans la même image retrouve sa valeur d'origine).
   */
  restore(): void {
    for (let i = this.saved.length - 1; i >= 0; i--) this.saved[i][0].quaternion.copy(this.saved[i][1]);
    for (let i = this.savedPos.length - 1; i >= 0; i--) this.savedPos[i][0].position.copy(this.savedPos[i][1]);
    this.saved.length = 0;
    this.savedPos.length = 0;
  }

  /** §2C.17 — rotation monde `qWorld` appliquée à l'os (autour de son origine) : L' = Pw⁻¹ R Pw L. */
  rotateWorldQuat(node: THREE.Object3D, qWorld: THREE.Quaternion): void {
    if (Math.abs(qWorld.w) >= 1 - 1e-12) return;
    this.parentWorldQuat(node);
    const d = this.pw.clone().invert().multiply(qWorld).multiply(this.pw);
    if (![d.x, d.y, d.z, d.w].every(Number.isFinite)) return;
    this.saved.push([node, node.quaternion.clone()]);
    node.quaternion.premultiply(d);
    node.updateMatrix();
  }

  /** §2C.17 — rotation monde autour d'un axe (degrés). */
  rotateWorld(node: THREE.Object3D, axisWorld: THREE.Vector3, deg: number): void {
    if (deg === 0 || !Number.isFinite(deg)) return;
    this.rotateWorldQuat(node, this.q.setFromAxisAngle(axisWorld, THREE.MathUtils.degToRad(deg)).clone());
  }

  /** §2C.17 — impose l'orientation monde de l'os. */
  setWorldQuat(node: THREE.Object3D, qWorld: THREE.Quaternion): void {
    this.parentWorldQuat(node);
    const local = this.pw.clone().invert().multiply(qWorld);
    if (![local.x, local.y, local.z, local.w].every(Number.isFinite)) return;
    this.saved.push([node, node.quaternion.clone()]);
    node.quaternion.copy(local);
    node.updateMatrix();
  }

  /** §2C.17 — translation monde de l'os (parent sans échelle). */
  translateWorld(node: THREE.Object3D, deltaWorld: THREE.Vector3): void {
    this.parentWorldQuat(node);
    const local = deltaWorld.clone().applyQuaternion(this.pw.clone().invert());
    if (![local.x, local.y, local.z].every(Number.isFinite)) return;
    this.savedPos.push([node, node.position.clone()]);
    node.position.add(local);
    node.updateMatrix();
  }

  private parentWorldQuat(node: THREE.Object3D): void {
    this.pw.identity();
    if (node.parent) {
      node.parent.updateWorldMatrix(true, false);
      node.parent.getWorldQuaternion(this.pw);
    }
  }

  /** Ajoute une rotation locale (axe du repère de l'os, degrés). */
  rotate(h: Humanoid, bone: VRMHumanBoneName, axis: THREE.Vector3, deg: number): void {
    if (deg === 0) return;
    const node = h.getNormalizedBoneNode(bone);
    if (!node) return;
    this.saved.push([node, node.quaternion.clone()]);
    node.quaternion.multiply(this.q.setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg)));
  }
}

export const AXIS_Y = new THREE.Vector3(0, 1, 0);
export const AXIS_Z = new THREE.Vector3(0, 0, 1);

/**
 * Jambes : cuisses rapprochées de `deg` (gauche −Z, droite +Z dans le repère
 * normalisé), pieds contre-tournés pour rester à plat.
 */
export function applyStance(t: BoneTweaks, h: Humanoid, deg: number): void {
  t.rotate(h, 'leftUpperLeg', AXIS_Z, -deg);
  t.rotate(h, 'rightUpperLeg', AXIS_Z, deg);
  t.rotate(h, 'leftFoot', AXIS_Z, deg);
  t.rotate(h, 'rightFoot', AXIS_Z, -deg);
}

/** Coudes : flexion de l'avant-bras (gauche −Y, droite +Y dans le repère normalisé). */
export function applyElbowFlex(t: BoneTweaks, h: Humanoid, deg: number): void {
  t.rotate(h, 'leftLowerArm', AXIS_Y, -deg);
  t.rotate(h, 'rightLowerArm', AXIS_Y, deg);
}

/**
 * §2C.16 (boardturn) — pas de rotation de la racine : rapprochement
 * exponentiel (entrée et sortie douces, taux 5/s) plafonné à maxSpeed (°/s).
 */
export function boardTurnStep(current: number, target: number, maxSpeed: number, delta: number): number {
  const diff = target - current;
  if (Math.abs(diff) < 0.05) return target;
  const step = diff * (1 - Math.exp(-delta * 5));
  return current + Math.max(-maxSpeed * delta, Math.min(maxSpeed * delta, step));
}

/** §2C.16/§2C.17 — mode `?boardturn=0|1|2` ; toute autre valeur (ou absence) donne `fallback`. */
export function readBoardTurnMode(search: string | null, fallback: 0 | 1 | 2): 0 | 1 | 2 {
  const raw = search === null ? null : new URLSearchParams(search).get('boardturn');
  if (raw === '0') return 0;
  if (raw === '1') return 1;
  if (raw === '2') return 2;
  return fallback;
}
