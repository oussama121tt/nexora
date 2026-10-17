/**
 * NEXORA-FIX2 §2C.26 — gestes de parole : bras moins amples (`?gesturecap=0|1`, défaut 1).
 *
 * Pendant la parole (état « speaking »), sauf salut de la main (hello-hand) :
 *  - élévation du bras (angle entre le bras supérieur et la verticale basse) plafonnée à
 *    SPEAK_ARM_MAX_DEG : la correction est une rotation monde du bras supérieur autour de
 *    l'axe (bras × bas), donc sans ambiguïté de signe ;
 *  - coude jamais quasi tendu : flexion >= SPEAK_ELBOW_MIN_FLEX_DEG, par rotation de l'avant-bras
 *    autour de l'axe (avant-bras × bras supérieur), même logique.
 * Vitesse ajoutée bornée (TWEAK_MAX_SPEED_DEG_S) : la correction s'applique progressivement.
 * Hors parole, la correction retombe à zéro au même rythme.
 *
 * Non fait ici (documenté dans le journal 2C.26) : poignets et doigts (griffe), qui demandent
 * des axes de rig à vérifier avant tout réglage.
 */
import * as THREE from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm-core';
import { BoneTweaks, approachLinear, TWEAK_MAX_SPEED_DEG_S } from './RestTweaks.js';

export const SPEAK_ARM_MAX_DEG = 50;
export const SPEAK_ELBOW_MIN_FLEX_DEG = 20;

/** Fenêtre de correction du bras (dépasse la limite) : au-delà de 0, la correction est active. */
export function armExcessDeg(angleFromDownDeg: number, maxDeg = SPEAK_ARM_MAX_DEG): number {
  return Math.max(0, angleFromDownDeg - maxDeg);
}

/** Flexion manquante du coude (0 si déjà au moins SPEAK_ELBOW_MIN_FLEX_DEG). */
export function elbowDeficitDeg(flexDeg: number, minDeg = SPEAK_ELBOW_MIN_FLEX_DEG): number {
  return Math.max(0, minDeg - flexDeg);
}

type Humanoid = { getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null };
const DOWN = new THREE.Vector3(0, -1, 0);
/** Avant du corps (rig VRM normalisé : l'avatar regarde +Z). */
const FORWARD = new THREE.Vector3(0, 0, 1);
const RAD = 180 / Math.PI;

export class SpeechArmCap {
  private readonly armApplied = { left: 0, right: 0 };
  private readonly bendApplied = { left: 0, right: 0 };

  /**
   * `active` : parole en cours (sinon la correction retombe à zéro).
   * `exemptArm` : salut de la main, bras non plafonnés (la flexion du coude reste garantie).
   */
  apply(t: BoneTweaks, h: Humanoid, active: boolean, delta: number, exemptArm: boolean): void {
    for (const s of ['left', 'right'] as const) {
      const up = h.getNormalizedBoneNode(`${s}UpperArm` as VRMHumanBoneName);
      const low = h.getNormalizedBoneNode(`${s}LowerArm` as VRMHumanBoneName);
      const hand = h.getNormalizedBoneNode(`${s}Hand` as VRMHumanBoneName);
      if (!up || !low || !hand) continue;
      const P = (o: THREE.Object3D) => { o.updateWorldMatrix(true, true); return o.getWorldPosition(new THREE.Vector3()); };

      // 1. élévation du bras
      const pu = P(up);
      const pl = P(low);
      const dArm = pl.clone().sub(pu).normalize();
      const angle = dArm.angleTo(DOWN) * RAD;
      const excess = active && !exemptArm ? armExcessDeg(angle) : 0;
      this.armApplied[s] = approachLinear(this.armApplied[s], excess, TWEAK_MAX_SPEED_DEG_S, delta);
      if (this.armApplied[s] > 0) {
        const axis = new THREE.Vector3().crossVectors(dArm, DOWN);
        if (axis.lengthSq() > 1e-10) t.rotateWorld(up, axis.normalize(), this.armApplied[s]);
      }

      // 2. flexion du coude (après correction du bras, positions relues)
      const puN = P(up);
      const plN = P(low);
      const phN = P(hand);
      const a = puN.clone().sub(plN); // coude -> épaule
      const b = phN.clone().sub(plN); // coude -> main
      const flex = (Math.PI - a.angleTo(b)) * RAD;
      const deficit = active ? elbowDeficitDeg(flex) : 0;
      this.bendApplied[s] = approachLinear(this.bendApplied[s], deficit, TWEAK_MAX_SPEED_DEG_S, delta);
      if (this.bendApplied[s] > 0) {
        // rotation de l'avant-bras qui rapproche la main de l'épaule : axe = (main−coude) × (épaule−coude).
        // Bras parfaitement tendu (axe nul) : la flexion se fait vers l'avant du corps, axe = (main−coude) × avant.
        let axis = new THREE.Vector3().crossVectors(b, a);
        if (axis.lengthSq() < 1e-6) axis = new THREE.Vector3().crossVectors(b, FORWARD);
        if (axis.lengthSq() > 1e-10) t.rotateWorld(low, axis.normalize(), this.bendApplied[s]);
      }
    }
  }
}
