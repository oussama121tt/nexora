import * as THREE from 'three';
import type { VRMHumanoid, VRMHumanBoneName } from '@pixiv/three-vrm';
import {
  POSTURE_LEAN_TARGET_IDLE_DEG,
  POSTURE_LEAN_TARGET_SPEAKING_DEG,
  POSTURE_LEAN_MAX_DEG,
  POSTURE_LEAN_TAU_S,
  POSTURE_BUST_WEIGHTS,
  POSTURE_FACE_WINDOW_DEG,
  POSTURE_FACE_WINDOW_EXPRESSIVE_DEG,
  POSTURE_EXPRESSIVE_TAGS,
  POSTURE_HEAD_MAX_DEG,
  POSTURE_HEAD_TAU_S,
  POSTURE_NECK_SHARE,
  POSTURE_MAX_RATE_DEG_S,
  POSTURE_EXEMPT_TAGS,
} from '../config.js';

/**
 * NEXORA-FIX2 §2C.11 — limiteur de posture.
 *
 * Mesuré (2C.11 A1) : les clips Mixamo retargetés penchent le buste en avant
 * (bassin -> tête 3-12°, tête +4 à +12 cm) et baissent la tête (face pitch
 * jusqu'à +12°), d'où l'impression de manque d'assurance.
 *
 * Placement (AvatarController.update) : APRÈS le mixer, l'atténuation et le
 * PoseLimiter, AVANT vrm.update. Plus rien n'écrit les os normalisés ensuite
 * (vrm.update recopie vers les os bruts, regard par expressions, ressorts
 * hors tronc ; GroundLock ne touche que le y racine) : le face pitch obtenu
 * ici est le face pitch FINAL, et le PoseLimiter (passe-bas du torse, clamp
 * monde de la tête) ne lisse ni ne combat la correction. Le regard (lookAt
 * par expressions, calculé depuis l'os head dans vrm.update) continue de
 * viser la caméra.
 *
 * Mesure (STOP-C1, option a) : lean et face pitch d'ORIGINE mesurés UNE
 * fois par image sur la pose post-mixer, avant toute correction ; les deux
 * corrections en sont déduites (pas de rétroaction sur la pose corrigée).
 *
 * Buste : contre-pitch spine/chest/upperChest (35/35/30) autour de l'axe
 * latéral horizontal du bassin, correction >= 0 (jamais vers l'arrière),
 * max 9° d'inclinaison. Compensation : la rotation que le buste impose à la
 * tête (angle de rotation réellement appliqué) est annulée par le cou (40 %)
 * et la tête (60 %) : le face pitch reste celui du clip. Hors plafond.
 * Fenêtre : l'excès du face pitch d'origine hors fenêtre ([-4, +3], [-6, +8]
 * pour les tags expressifs) est corrigé par le cou et la tête, max 12°.
 * Lissage du premier ordre (indépendant du framerate) + plafond de vitesse,
 * aussi sur l'angle de rotation appliqué au buste (C2 : <= 18°/s ajoutés).
 */

export interface PostureConfig {
  leanTargetIdleDeg: number;
  leanTargetSpeakingDeg: number;
  leanMaxDeg: number;
  leanTauS: number;
  bustWeights: { spine: number; chest: number; upperChest: number };
  faceWindowDeg: readonly [number, number];
  faceWindowExpressiveDeg: readonly [number, number];
  expressiveTags: readonly string[];
  headMaxDeg: number;
  headTauS: number;
  neckShare: number;
  maxRateDegS: number;
  exemptTags: readonly string[];
}

export const DEFAULT_POSTURE_CONFIG: PostureConfig = {
  leanTargetIdleDeg: POSTURE_LEAN_TARGET_IDLE_DEG,
  leanTargetSpeakingDeg: POSTURE_LEAN_TARGET_SPEAKING_DEG,
  leanMaxDeg: POSTURE_LEAN_MAX_DEG,
  leanTauS: POSTURE_LEAN_TAU_S,
  bustWeights: POSTURE_BUST_WEIGHTS,
  faceWindowDeg: POSTURE_FACE_WINDOW_DEG,
  faceWindowExpressiveDeg: POSTURE_FACE_WINDOW_EXPRESSIVE_DEG,
  expressiveTags: POSTURE_EXPRESSIVE_TAGS,
  headMaxDeg: POSTURE_HEAD_MAX_DEG,
  headTauS: POSTURE_HEAD_TAU_S,
  neckShare: POSTURE_NECK_SHARE,
  maxRateDegS: POSTURE_MAX_RATE_DEG_S,
  exemptTags: POSTURE_EXEMPT_TAGS,
};

const RAD2DEG = 180 / Math.PI;

interface V3 { x: number; y: number; z: number }
const dot = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;

/** Inclinaison (°) du vecteur bassin -> tête dans le plan sagittal (avant f, haut u). */
export function leanDeg(hipsToHead: V3, forward: V3, up: V3): number {
  const lean = Math.atan2(dot(hipsToHead, forward), dot(hipsToHead, up)) * RAD2DEG;
  return Number.isFinite(lean) ? lean : 0;
}

/** Correction d'inclinaison voulue (°) : >= 0, saturée au max ; 0 si NaN. */
export function bustDesiredDeg(lean: number, speaking: boolean, cfg: PostureConfig = DEFAULT_POSTURE_CONFIG): number {
  if (!Number.isFinite(lean)) return 0;
  const target = speaking ? cfg.leanTargetSpeakingDeg : cfg.leanTargetIdleDeg;
  return Math.min(cfg.leanMaxDeg, Math.max(0, lean - target));
}

/** Le tag (mood ou geste) autorise-t-il la fenêtre de tête assouplie ? */
export function isExpressive(tags: ReadonlyArray<string | null | undefined>, cfg: PostureConfig = DEFAULT_POSTURE_CONFIG): boolean {
  return tags.some((t) => !!t && cfg.expressiveTags.includes(t));
}

/**
 * Correction de tête voulue (°, signée : positive = relever le visage) :
 * excès du face pitch (positif = vers le bas) hors fenêtre, saturé à ±max.
 */
export function headDesiredDeg(facePitch: number, expressive: boolean, cfg: PostureConfig = DEFAULT_POSTURE_CONFIG): number {
  if (!Number.isFinite(facePitch)) return 0;
  const [lo, hi] = expressive ? cfg.faceWindowExpressiveDeg : cfg.faceWindowDeg;
  const excess = facePitch > hi ? facePitch - hi : facePitch < lo ? facePitch - lo : 0;
  return Math.max(-cfg.headMaxDeg, Math.min(cfg.headMaxDeg, excess));
}

/**
 * Lissage du premier ordre indépendant du framerate (constante tau) puis
 * plafond de vitesse (°/s). dt <= 0 ou valeurs non finies : état inchangé.
 */
export function smoothToward(prev: number, desired: number, dt: number, tauS: number, maxRateDegS: number): number {
  if (!Number.isFinite(prev)) return 0;
  if (!Number.isFinite(desired) || !Number.isFinite(dt) || dt <= 0) return prev;
  const a = tauS > 0 ? 1 - Math.exp(-dt / tauS) : 1;
  let step = (desired - prev) * a;
  const cap = maxRateDegS > 0 ? maxRateDegS * dt : Infinity;
  if (step > cap) step = cap;
  else if (step < -cap) step = -cap;
  return prev + step;
}

/**
 * Gain géométrique (rad d'inclinaison par rad de rotation, positif) d'une
 * rotation autour de l'axe latéral `axis` (sens + = vers l'arrière) passant
 * par `pivot`, sur l'inclinaison bassin -> tête. Linéarisation exacte au 1er ordre.
 */
export function leanGainPerRad(hips: V3, head: V3, pivot: V3, axis: V3, forward: V3, up: V3): number {
  const v = { x: head.x - hips.x, y: head.y - hips.y, z: head.z - hips.z };
  const r = { x: head.x - pivot.x, y: head.y - pivot.y, z: head.z - pivot.z };
  // Déplacement de la tête par rad : axis × r.
  const d = { x: axis.y * r.z - axis.z * r.y, y: axis.z * r.x - axis.x * r.z, z: axis.x * r.y - axis.y * r.x };
  const vf = dot(v, forward);
  const vu = dot(v, up);
  const den = vf * vf + vu * vu;
  if (den < 1e-12) return 0;
  const dLean = (vu * dot(d, forward) - vf * dot(d, up)) / den;
  return Number.isFinite(dLean) ? -dLean : 0;
}

export interface PostureContext {
  speaking: boolean;
  sitting: boolean;
  /** Geste ponctuel en cours (exceptions tableau, tags expressifs). */
  oneshotTag: string | null;
  /** Fond (mood) courant (tags expressifs). */
  moodClip: string | null;
}

export interface PostureDebug {
  /** Inclinaison bassin -> tête d'origine (pose post-mixer). */
  leanDeg: number;
  /** Correction d'inclinaison du buste (° de lean). */
  bustDeg: number;
  /** Face pitch d'origine (pose post-mixer, + = vers le bas). */
  facePitchDeg: number;
  /** Correction de fenêtre (° de face pitch, + = relever). */
  headDeg: number;
  /** Compensation cou/tête de la rotation du buste (°). */
  compDeg: number;
  active: boolean;
  speaking: boolean;
  expressive: boolean;
}

const BUST_BONES: Array<['spine' | 'chest' | 'upperChest', VRMHumanBoneName]> = [
  ['spine', 'spine'], ['chest', 'chest'], ['upperChest', 'upperChest'],
];

export class PostureLimiter {
  private bust = 0;
  /** Rotation du buste appliquée (°), plafonnée en vitesse. */
  private bustRot = 0;
  private head = 0;
  private last: PostureDebug = PostureLimiter.emptyDebug();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  /** Quaternions locaux d'avant correction des os touchés (restore()). */
  private readonly pre = new Map<THREE.Object3D, THREE.Quaternion>();

  constructor(private readonly cfg: PostureConfig = DEFAULT_POSTURE_CONFIG) {}

  /** Correction de buste lissée (°) ; inactive -> retour lissé vers 0. */
  stepBust(lean: number, speaking: boolean, active: boolean, dt: number): number {
    const desired = active ? bustDesiredDeg(lean, speaking, this.cfg) : 0;
    this.bust = smoothToward(this.bust, desired, dt, this.cfg.leanTauS, this.cfg.maxRateDegS);
    return this.bust;
  }

  /** Correction de tête lissée (°, + = relever) ; inactive -> retour lissé vers 0. */
  stepHead(facePitch: number, expressive: boolean, active: boolean, dt: number): number {
    const desired = active ? headDesiredDeg(facePitch, expressive, this.cfg) : 0;
    this.head = smoothToward(this.head, desired, dt, this.cfg.headTauS, this.cfg.maxRateDegS);
    return this.head;
  }

  /**
   * Rend aux os touchés leur valeur d'avant correction (début de l'image
   * suivante). Mesuré C1 : upperChest n'est pas remis au repos et sert de
   * base à l'atténuation d'intensité (k < 1) ; sans restauration, la
   * correction de l'image précédente revenait dans la pose « d'origine »
   * (idle3 k = 0,6 : face pitch d'origine 9,3° au lieu de 10,0°).
   */
  restore(): void {
    for (const [node, q] of this.pre) {
      node.quaternion.copy(q);
      node.updateMatrix();
    }
    this.pre.clear();
  }

  reset(): void {
    this.restore();
    this.bust = 0;
    this.bustRot = 0;
    this.head = 0;
    this.last = PostureLimiter.emptyDebug();
  }

  private static emptyDebug(): PostureDebug {
    return { leanDeg: 0, bustDeg: 0, facePitchDeg: 0, headDeg: 0, compDeg: 0, active: false, speaking: false, expressive: false };
  }

  getDebug(): PostureDebug {
    return { ...this.last };
  }

  /** Applique la correction aux os normalisés (voir l'en-tête pour le placement). */
  apply(humanoid: VRMHumanoid, dt: number, ctx: PostureContext): void {
    const hips = humanoid.getNormalizedBoneNode('hips');
    const head = humanoid.getNormalizedBoneNode('head');
    if (!hips || !head) return;
    const exempt = !!ctx.oneshotTag && this.cfg.exemptTags.includes(ctx.oneshotTag);
    const active = !ctx.sitting && !exempt;
    const expressive = isExpressive([ctx.oneshotTag, ctx.moodClip], this.cfg);

    head.updateWorldMatrix(true, false);
    const pHips = hips.getWorldPosition(new THREE.Vector3());
    const pHead = head.getWorldPosition(new THREE.Vector3());
    // Repère du bassin sans yaw : avant horizontal du bassin, haut monde.
    const up = new THREE.Vector3(0, 1, 0);
    const fwd = this.v1.set(0, 0, 1).applyQuaternion(hips.getWorldQuaternion(this.q1));
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1);
    fwd.normalize();
    const axis = this.v2.crossVectors(fwd, up).normalize(); // + = vers l'arrière
    // Mesure unique sur la pose post-mixer : lean et face pitch d'origine.
    const lean = leanDeg(pHead.clone().sub(pHips), fwd, up);
    const hf = new THREE.Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(this.q1));
    const facePitch = -Math.asin(THREE.MathUtils.clamp(hf.y, -1, 1)) * RAD2DEG;
    const bustDeg = this.stepBust(lean, ctx.speaking, active, dt);
    const headDeg = this.stepHead(facePitch, expressive, active, dt);

    // Buste : rotation totale (rad) répartie sur spine/chest/upperChest.
    // Rotation = correction de lean / gain (gain < 1, variable avec la pose) :
    // plafond de vitesse aussi sur l'angle APPLIQUÉ (mesuré C2 : 25-30°/s
    // aux bascules de clip avec le seul plafond en unités de lean).
    const bones: Array<{ node: THREE.Object3D; w: number }> = [];
    let targetDeg = 0;
    if (bustDeg > 1e-4) {
      for (const [key, name] of BUST_BONES) {
        const node = humanoid.getNormalizedBoneNode(name);
        if (node) bones.push({ node, w: this.cfg.bustWeights[key] });
      }
      const wSum = bones.reduce((a, b) => a + b.w, 0);
      if (wSum > 0) {
        let gain = 0;
        for (const b of bones) {
          b.w /= wSum;
          const pivot = b.node.getWorldPosition(new THREE.Vector3());
          gain += b.w * leanGainPerRad(pHips, pHead, pivot, axis, fwd, up);
        }
        gain = Math.max(gain, 0.3);
        const t = bustDeg / gain;
        if (Number.isFinite(t)) targetDeg = t;
      }
    }
    this.bustRot = smoothToward(this.bustRot, targetDeg, dt, 0, this.cfg.maxRateDegS);
    let bustRad = 0;
    if (this.bustRot > 1e-4) {
      if (bones.length === 0) {
        for (const [key, name] of BUST_BONES) {
          const node = humanoid.getNormalizedBoneNode(name);
          if (node) bones.push({ node, w: this.cfg.bustWeights[key] });
        }
        const wSum = bones.reduce((a, b) => a + b.w, 0);
        for (const b of bones) b.w = wSum > 0 ? b.w / wSum : 0;
      }
      bustRad = THREE.MathUtils.degToRad(this.bustRot);
      for (const b of bones) this.rotateAboutWorldAxis(b.node, axis, b.w * bustRad);
      if (bones.length === 0) bustRad = 0;
    }

    // Cou/tête : compensation (- rotation du buste, hors plafond) + fenêtre.
    const rad = THREE.MathUtils.degToRad(headDeg) - bustRad;
    const neck = humanoid.getNormalizedBoneNode('neck');
    if (Math.abs(rad) > 1e-6 && Number.isFinite(rad)) {
      if (neck) this.rotateAboutWorldAxis(neck, axis, rad * this.cfg.neckShare);
      this.rotateAboutWorldAxis(head, axis, rad * (neck ? 1 - this.cfg.neckShare : 1));
    }
    this.last = { leanDeg: lean, bustDeg, facePitchDeg: facePitch, headDeg, compDeg: bustRad * RAD2DEG, active, speaking: ctx.speaking, expressive };
  }

  /** Rotation monde autour d'un axe passant par l'os : L' = (Pw⁻¹ R Pw) L. */
  private rotateAboutWorldAxis(node: THREE.Object3D, axisWorld: THREE.Vector3, angle: number): void {
    if (!Number.isFinite(angle) || angle === 0) return;
    const pw = this.q2.identity();
    if (node.parent) {
      node.parent.updateWorldMatrix(true, false);
      node.parent.getWorldQuaternion(pw);
    }
    const r = new THREE.Quaternion().setFromAxisAngle(axisWorld, angle);
    const delta = pw.clone().invert().multiply(r).multiply(pw);
    if (![delta.x, delta.y, delta.z, delta.w].every(Number.isFinite)) return;
    if (!this.pre.has(node)) this.pre.set(node, node.quaternion.clone());
    node.quaternion.premultiply(delta);
    node.updateMatrix();
  }
}
