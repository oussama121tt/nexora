/**
 * NEXORA-FIX2 §2C.27 — poignets et doigts pendant la parole (`?handcap=0|1`, défaut 1).
 *
 * Pendant la parole (état « speaking ») uniquement, le poignet et les doigts sont ramenés
 * dans une plage naturelle, par rotations monde autour d'axes calculés sur la géométrie de la main :
 *  - poignet, flexion/extension : angle signé entre l'avant-bras et la main, dans le plan ⟂ à l'axe
 *    transversal (index−auriculaire), borné à ±SPEAK_WRIST_FLEX_MAX_DEG (extension et flexion
 *    bornées pareil : le sens de l'extension n'est pas mesuré séparément) ;
 *  - poignet, déviation : même principe dans le plan ⟂ à la normale de paume, borné à ±SPEAK_WRIST_DEV_MAX_DEG ;
 *  - doigts (index, majeur, annulaire, auriculaire ; pouce exclu) : écart latéral par rapport au majeur
 *    borné à ±SPEAK_FINGER_SPREAD_MAX_DEG (écart index−auriculaire ≤ 12°), sauf salut de la main
 *    (hello-hand) pour l'écart seulement ; flexion de chaque doigt ramenée à ±SPEAK_FINGER_FLEX_BAND_DEG
 *    de la moyenne des trois autres doigts (flexion homogène, ni griffe ni poing).
 * Chaque correction est lissée à TWEAK_MAX_SPEED_DEG_S (18°/s) et retombe à zéro hors parole.
 * Les axes du rig ne sont pas supposés : tout est recalculé depuis les positions des articulations.
 */
import * as THREE from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm-core';
import { BoneTweaks, approachLinear, TWEAK_MAX_SPEED_DEG_S } from './RestTweaks.js';

export const SPEAK_WRIST_FLEX_MAX_DEG = 25;
export const SPEAK_WRIST_DEV_MAX_DEG = 15;
/** Écart de chaque doigt par rapport au majeur : index−auriculaire reste ≤ 2 × 6° = 12°. */
export const SPEAK_FINGER_SPREAD_MAX_DEG = 6;
/** Flexion homogène : chaque doigt reste à ±15° de la moyenne des trois autres doigts. */
export const SPEAK_FINGER_FLEX_BAND_DEG = 15;

const FINGERS = ['index', 'middle', 'ring', 'little'] as const;
const RAD = 180 / Math.PI;
/** Indices des états lissés : 0 = flexion poignet, 1 = déviation, 2..5 = écart des doigts, 6..9 = flexion des doigts. */
const WRIST_FLEX = 0;
const WRIST_DEV = 1;
const SPREAD = 2;
const BEND = 6;
const STATE_SIZE = 10;

type Humanoid = { getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null };
type Side = 'left' | 'right';

/** Angle signé (degrés) de `a` vers `b` autour de `axis` (règle de la main droite). */
export function signedAngleDeg(a: THREE.Vector3, b: THREE.Vector3, axis: THREE.Vector3): number {
  const angle = a.angleTo(b) * RAD;
  return new THREE.Vector3().crossVectors(a, b).dot(axis) < 0 ? -angle : angle;
}

/**
 * Rotation (degrés, même sens que `signedAngleDeg`) qui ramène `angle` dans [-limit, limit].
 * Nulle si l'angle est déjà dans la plage.
 */
export function clampCorrectionDeg(angle: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, angle)) - angle;
}

/** Projection de `v` sur le plan ⟂ à `axis`, normalisée. */
function planar(v: THREE.Vector3, axis: THREE.Vector3): THREE.Vector3 {
  return v.clone().sub(axis.clone().multiplyScalar(v.dot(axis))).normalize();
}

export class SpeechHandCap {
  private readonly applied: Record<Side, number[]> = {
    left: new Array<number>(STATE_SIZE).fill(0),
    right: new Array<number>(STATE_SIZE).fill(0),
  };

  /**
   * `active` : parole en cours (sinon la correction retombe à zéro).
   * `exemptSpread` : salut de la main (hello-hand), écart des doigts non corrigé.
   */
  apply(t: BoneTweaks, h: Humanoid, active: boolean, delta: number, exemptSpread: boolean): void {
    for (const s of ['left', 'right'] as const) {
      this.applySide(t, h, s, active, delta, exemptSpread);
    }
  }

  private applySide(t: BoneTweaks, h: Humanoid, s: Side, active: boolean, delta: number, exemptSpread: boolean): void {
    const bone = (name: string) => h.getNormalizedBoneNode(name as VRMHumanBoneName);
    const low = bone(`${s}LowerArm`);
    const hand = bone(`${s}Hand`);
    const fingers = FINGERS.map((f) => {
      const cap = f[0].toUpperCase() + f.slice(1);
      return { prox: bone(`${s}${cap}Proximal`), inter: bone(`${s}${cap}Intermediate`) };
    });
    if (!low || !hand || fingers.some((f) => !f.prox || !f.inter)) return;
    const st = this.applied[s];
    // rien d'appliqué et rien à corriger : pas de géométrie à calculer
    if (!active && st.every((v) => v === 0)) return;

    const P = (o: THREE.Object3D) => { o.updateWorldMatrix(true, true); return o.getWorldPosition(new THREE.Vector3()); };
    /** Repère de la main : axe transversal (index → auriculaire), direction du majeur, normale de paume. */
    const frame = () => {
      const W = P(hand);
      const f = W.clone().sub(P(low)).normalize();
      const across = P(fingers[3].prox!).sub(P(fingers[0].prox!)).normalize();
      const dir = P(fingers[1].prox!).sub(W).normalize();
      const normal = new THREE.Vector3().crossVectors(across, dir).normalize();
      return { f, across, dir, normal };
    };

    // 1. poignet, flexion/extension : rotation autour de l'axe transversal, pivot au poignet
    let g = frame();
    const flexRaw = signedAngleDeg(planar(g.f, g.across), planar(g.dir, g.across), g.across);
    st[WRIST_FLEX] = approachLinear(st[WRIST_FLEX], active ? clampCorrectionDeg(flexRaw, SPEAK_WRIST_FLEX_MAX_DEG) : 0, TWEAK_MAX_SPEED_DEG_S, delta);
    if (st[WRIST_FLEX] !== 0) t.rotateWorld(hand, g.across, st[WRIST_FLEX]);

    // 2. poignet, déviation : rotation autour de la normale de paume
    g = frame();
    const devRaw = signedAngleDeg(planar(g.f, g.normal), planar(g.dir, g.normal), g.normal);
    st[WRIST_DEV] = approachLinear(st[WRIST_DEV], active ? clampCorrectionDeg(devRaw, SPEAK_WRIST_DEV_MAX_DEG) : 0, TWEAK_MAX_SPEED_DEG_S, delta);
    if (st[WRIST_DEV] !== 0) t.rotateWorld(hand, g.normal, st[WRIST_DEV]);

    // 3. doigts, écart latéral : rotation autour de la normale de paume, pivot à la base du doigt
    g = frame();
    const middleDir = planar(P(fingers[1].inter!).sub(P(fingers[1].prox!)).normalize(), g.normal);
    FINGERS.forEach((_, i) => {
      const { prox, inter } = fingers[i];
      const dir = planar(P(inter!).sub(P(prox!)).normalize(), g.normal);
      const spreadRaw = signedAngleDeg(middleDir, dir, g.normal);
      const exempt = exemptSpread || !active;
      const target = exempt ? 0 : clampCorrectionDeg(spreadRaw, SPEAK_FINGER_SPREAD_MAX_DEG);
      st[SPREAD + i] = approachLinear(st[SPREAD + i], target, TWEAK_MAX_SPEED_DEG_S, delta);
      if (st[SPREAD + i] !== 0) t.rotateWorld(prox!, g.normal, st[SPREAD + i]);
    });

    // 4. doigts, flexion homogène : chaque doigt à ±15° de la moyenne des autres, rotation autour de l'axe transversal
    g = frame();
    const handFlat = planar(g.dir, g.across);
    const bends = FINGERS.map((_, i) => {
      const { prox, inter } = fingers[i];
      const dir = planar(P(inter!).sub(P(prox!)).normalize(), g.across);
      return signedAngleDeg(handFlat, dir, g.across);
    });
    // moyenne des trois autres doigts (et non des quatre) : la cible ne dépend pas du doigt corrigé, donc converge
    const sum = bends.reduce((a, b) => a + b, 0);
    FINGERS.forEach((_, i) => {
      const meanOthers = (sum - bends[i]) / (bends.length - 1);
      const target = active ? clampCorrectionDeg(bends[i] - meanOthers, SPEAK_FINGER_FLEX_BAND_DEG) : 0;
      st[BEND + i] = approachLinear(st[BEND + i], target, TWEAK_MAX_SPEED_DEG_S, delta);
      if (st[BEND + i] !== 0) t.rotateWorld(fingers[i].prox!, g.across, st[BEND + i]);
    });
  }
}
