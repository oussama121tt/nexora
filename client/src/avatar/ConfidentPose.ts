/**
 * NEXORA-FIX2 §2C.17 — posture assurée au repos et à l'écoute (`?confident=0|1`).
 *
 * Mesuré (2C.17 3a, idle-base / idle / happy-idle / écoute) : épaules 10,2 à
 * 10,6 cm sous la base du cou et avancées de 1,7 à 2,6 cm devant l'upperChest,
 * buste penché de 2,1° (limiteur de posture), bras à 2,2-3,8 cm du torse au
 * coude, mains à 0,2-0,5 cm des hanches, doigts écartés de 14 à 23° et fléchis
 * de façon inégale (écart type 7-8°), pieds à 28,7 cm, bassin à plat.
 *
 * Retouches (même mécanisme que RestTweaks : posées après la posture, avant
 * vrm.update, retirées au début de l'image suivante), pondérées par un poids
 * qui tend vers 1 au repos (clips idle-base, idle, happy-idle, sans geste,
 * debout) et vers 0 sinon, à vitesse bornée : aucune rotation ajoutée ne
 * varie de plus de TWEAK_MAX_SPEED_DEG_S par seconde du fait du fondu.
 *  - épaules : clavicules reculées et un peu abaissées (le bras suit) ;
 *  - buste : extension spine/chest/upperChest, compensée au cou et à la tête,
 *    puis face pitch ramené dans [-1, +2]° (correction bornée et lissée) ;
 *  - bras : abduction autour de l'axe avant du buste (abaissement compensé) ;
 *  - doigts : écart réduit de moitié, flexion homogène (MCP et PIP visées) ;
 *  - bassin : bascule autour de l'axe avant passant par la hanche d'appui,
 *    buste contre-tourné, jambes résolues en IK à deux os vers la position
 *    et l'orientation d'origine des pieds (semelles et appuis inchangés).
 */
import * as THREE from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm-core';
import { BoneTweaks, approachLinear, TWEAK_MAX_SPEED_DEG_S } from './RestTweaks.js';

export const CONFIDENT = {
  shoulderRetractDeg: 10,
  shoulderDepressDeg: 4,
  /**
   * §2C.19 (`?shoulders=1`) — élévation des clavicules au lieu de l'abaissement :
   * épaules ≈ 2 cm plus haut (8 à 9 cm sous la base du cou), pente cou-épaule
   * réduite sans haussement ; le bras est contre-tourné d'autant (écart conservé).
   */
  shoulderRaiseDeg: 7,
  /** §2C.19 — recul compensatoire des clavicules quand elles remontent (avancée dans [−0,5 ; +0,6] cm). */
  shoulderRaiseRetractExtraDeg: 0.25,
  /** Ouverture de la poitrine (extension fixe de l'upperChest). */
  upperChestExtendDeg: 2.5,
  /** Inclinaison bassin -> tête visée (°) ; spine/chest complètent, au plus leanMaxExtraDeg. */
  leanTargetDeg: 0.5,
  leanMaxExtraDeg: 3,
  // fenêtre visée [-1, +2]° avec 0,2° de marge (lissage)
  faceWindowDeg: [-0.8, 1.8] as const,
  faceMaxExtraDeg: 6,
  armAbductDeg: 5,
  /**
   * §2C.18 — écart visé par doigt autour du majeur (°, index -> auriculaire,
   * repère de la main) : index-auriculaire ≈ 8° (6 à 10° visés), au lieu d'un
   * écart proportionnel qui serrait les doigts (2° en idle).
   */
  fingerSpreadOffsetsDeg: [2.7, 0, -2.2, -4.5] as const,
  fingerMcpDeg: 15,
  fingerPipDeg: 20,
  fingerMaxDeltaDeg: 15,
  stanceDeg: 4.5,
  /** §2C.18 — bascule ajoutée 1,65° (≈ 1,2° nets avec le clip), au lieu de 2,5°. */
  pelvisRollDeg: 1.65,
  /**
   * §2C.18 — pivot de la bascule entre la hanche d'appui (0) et le centre du
   * bassin (1) : la hanche d'appui monte un peu (jambe d'appui tendue), la
   * hanche libre descend moins, d'où une flexion ajoutée du genou libre <= 6°.
   */
  pelvisPivotToCenter: 0.85,
  /**
   * Amplitude de référence (°) du fondu : poids 0 -> 1 en maxDeg / 18 s, au-dessus
   * de la plus grande rotation fixe (épaule-bras : recul, abaissement et abduction
   * cumulés ≈ 14°).
   */
  maxDeg: 15,
} as const;

/**
 * Plafond (°/s) des composantes qui suivent le clip (doigts, genou, lean, face
 * pitch) : marge sous TWEAK_MAX_SPEED_DEG_S, l'axe monde bougeant avec le clip.
 */
export const CONFIDENT_ADAPTIVE_RATE_DEG_S = 16;

/** Vitesse du poids (1/s) : poids × maxDeg varie de TWEAK_MAX_SPEED_DEG_S par seconde au plus. */
export const CONFIDENT_WEIGHT_RATE = TWEAK_MAX_SPEED_DEG_S / CONFIDENT.maxDeg;

/** Poids suivant (vitesse bornée). */
export function confidentWeightStep(w: number, active: boolean, delta: number): number {
  return approachLinear(w, active ? 1 : 0, CONFIDENT_WEIGHT_RATE, delta);
}

/**
 * Angle intérieur (°) au genou pour une distance hanche -> cheville `dist`
 * (loi des cosinus), borné à [0, 180] si la cible est hors d'atteinte.
 */
export function interiorAngleDeg(a: number, b: number, dist: number): number {
  const c = (a * a + b * b - dist * dist) / (2 * a * b);
  return THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(c, -1, 1)));
}

/** Angle signé (°) pour amener `v` sur `to` autour de `n` (projections dans le plan ⟂ n). */
export function signedAngleAboutDeg(v: THREE.Vector3, to: THREE.Vector3, n: THREE.Vector3): number {
  const a = v.clone().addScaledVector(n, -v.dot(n));
  const b = to.clone().addScaledVector(n, -to.dot(n));
  if (a.lengthSq() < 1e-12 || b.lengthSq() < 1e-12) return 0;
  return THREE.MathUtils.radToDeg(Math.atan2(new THREE.Vector3().crossVectors(a, b).dot(n), a.dot(b)));
}

type Humanoid = { getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null };
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'] as const;
const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3(0, 0, 1);
/** Inclinaison bassin -> tête par degré de rotation spine/chest (≈ 0,8, mesuré sur la pose). */
const LEAN_GAIN = 0.8;

export interface ConfidentDebug {
  weight: number;
  faceExtraDeg: number;
  /** §2C.19 — élévation appliquée aux clavicules (°). */
  shoulderRaiseDeg: number;
}

export class ConfidentPose {
  private w = 0;
  private faceExtra = 0;
  private leanExtra = 0;
  /** Valeurs ajoutées aux doigts (°, poids compris), par articulation. */
  private readonly joint = new Map<string, number>();

  /** §2C.19 — élévation des clavicules (lissée), poids et fondu du geste compris. */
  private shoulderRaise = 0;

  /**
   * Poids initial (1 : déjà au repos au chargement, pas de fondu d'entrée) ;
   * `raiseShoulders` (§2C.19, `?shoulders=`) : élévation au lieu de l'abaissement.
   */
  constructor(initialWeight = 0, private readonly raiseShoulders = false) {
    this.w = initialWeight;
    if (raiseShoulders) this.shoulderRaise = CONFIDENT.shoulderRaiseDeg * initialWeight;
  }

  getDebug(): ConfidentDebug {
    return { weight: this.w, faceExtraDeg: this.faceExtra, shoulderRaiseDeg: this.shoulderRaise };
  }

  /**
   * Pose les retouches (pondérées) ; `active` = repos ou écoute, debout, sans geste.
   * `gestureWeight` (§2C.18, option d) : poids du geste ponctuel dans le mixer ;
   * l'abduction des bras est multipliée par (1 − gestureWeight), elle s'efface donc
   * exactement avec le fondu d'entrée du geste (comme le fond qu'elle complète).
   */
  apply(t: BoneTweaks, h: Humanoid, active: boolean, delta: number, gestureWeight = 0): void {
    this.w = confidentWeightStep(this.w, active, delta);
    const w = this.w;
    if (w <= 0 && this.faceExtra === 0 && this.leanExtra === 0 && this.shoulderRaise === 0 && [...this.joint.values()].every((v) => v === 0)) return;
    const N = (n: VRMHumanBoneName) => h.getNormalizedBoneNode(n);
    const hips = N('hips');
    if (!hips) return;
    const P = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); return o.getWorldPosition(new THREE.Vector3()); };
    const Q = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); return o.getWorldQuaternion(new THREE.Quaternion()); };
    // Repère du bassin sans lacet : avant horizontal, haut monde, gauche de l'avatar.
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(Q(hips));
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1);
    fwd.normalize();
    const left = new THREE.Vector3().crossVectors(UP, fwd).normalize();
    const back = new THREE.Vector3().crossVectors(fwd, UP).normalize(); // + = vers l'arrière

    // 1. Bassin : appui sur la jambe gauche, pieds tenus par IK.
    const legs = (['left', 'right'] as const).map((s) => {
      const foot = N(`${s}Foot`);
      return foot ? { s, foot, pos: P(foot), quat: Q(foot) } : null;
    });
    const roll = CONFIDENT.pelvisRollDeg * w;
    const hipsCenter = () => { const l = N('leftUpperLeg'), r = N('rightUpperLeg'); return l && r ? P(l).add(P(r)).multiplyScalar(0.5) : P(hips); };
    const stand = N('leftUpperLeg');
    const spine = N('spine');
    // IK aussi à poids nul tant que la flexion ajoutée du genou n'est pas revenue à 0.
    if (stand && legs[0] && legs[1] && (roll > 0 || this.joint.get('left:knee') || this.joint.get('right:knee'))) {
      if (roll > 0) {
        const pivot = P(stand).lerp(hipsCenter(), CONFIDENT.pelvisPivotToCenter);
        const hp = P(hips);
        const r = new THREE.Quaternion().setFromAxisAngle(fwd, THREE.MathUtils.degToRad(roll));
        t.rotateWorldQuat(hips, r);
        t.translateWorld(hips, hp.clone().sub(pivot).applyQuaternion(r).add(pivot).sub(hp));
        if (spine) t.rotateWorld(spine, fwd, -roll);
      }
      for (const leg of legs) if (leg) this.solveLeg(t, h, leg.s, leg.pos, leg.quat, left, delta);
    }

    // 2. Buste : poitrine ouverte (upperChest), puis spine/chest jusqu'au lean
    // visé (lissé, borné) ; le tout compensé au cou (40 %) et à la tête (60 %).
    const neck = N('neck');
    const head = N('head');
    const upperChest = N('upperChest');
    const chest = N('chest');
    let ext = 0;
    if (upperChest) {
      t.rotateWorld(upperChest, back, CONFIDENT.upperChestExtendDeg * w);
      ext += CONFIDENT.upperChestExtendDeg * w;
    }
    if (head) {
      const hh = P(head).sub(P(hips));
      const lean = THREE.MathUtils.radToDeg(Math.atan2(hh.dot(fwd), hh.dot(UP)));
      const want = THREE.MathUtils.clamp((lean - CONFIDENT.leanTargetDeg) / LEAN_GAIN, 0, CONFIDENT.leanMaxExtraDeg);
      this.leanExtra = approachLinear(this.leanExtra, want * w, CONFIDENT_ADAPTIVE_RATE_DEG_S, delta);
      const e = this.leanExtra;
      for (const node of [spine, chest]) if (node) { t.rotateWorld(node, back, e / 2); ext += e / 2; }
    }
    if (neck) t.rotateWorld(neck, back, -ext * 0.4);
    if (head) t.rotateWorld(head, back, -ext * (neck ? 0.6 : 1));
    // Face pitch (+ = vers le bas) ramené dans la fenêtre, borné et lissé.
    if (head) {
      const hf = new THREE.Vector3(0, 0, 1).applyQuaternion(Q(head));
      const fp = -THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(hf.y, -1, 1)));
      const [lo, hi] = CONFIDENT.faceWindowDeg;
      const want = THREE.MathUtils.clamp(THREE.MathUtils.clamp(fp, lo, hi) - fp, -CONFIDENT.faceMaxExtraDeg, CONFIDENT.faceMaxExtraDeg);
      // fp ne contient pas encore la correction de cette image : `want` est la correction totale.
      this.faceExtra = approachLinear(this.faceExtra, want * w, CONFIDENT_ADAPTIVE_RATE_DEG_S, delta);
      const e = this.faceExtra;
      if (neck) t.rotateWorld(neck, back, -e * 0.4);
      t.rotateWorld(head, back, -e * (neck ? 0.6 : 1));
    }

    // 3. Épaules reculées et abaissées, bras écartés : rotations dans le repère
    // propre de l'os (comme RestTweaks) — pas de couplage avec le mouvement du clip.
    const gestureFade = 1 - THREE.MathUtils.clamp(gestureWeight, 0, 1);
    // §2C.19 : élévation visée w × (1 − poids du geste), lissée (vitesse ajoutée bornée).
    if (this.raiseShoulders) {
      // (1 − poids)² : la composante épaules s'efface plus tôt au départ d'un geste.
      this.shoulderRaise = approachLinear(this.shoulderRaise, CONFIDENT.shoulderRaiseDeg * w * gestureFade * gestureFade, CONFIDENT_ADAPTIVE_RATE_DEG_S, delta);
    }
    for (const [s, sign] of [['left', 1], ['right', -1]] as const) {
      const sh = N(`${s}Shoulder`);
      const arm = N(`${s}UpperArm`);
      const retract = (CONFIDENT.shoulderRetractDeg + (this.raiseShoulders ? CONFIDENT.shoulderRaiseRetractExtraDeg : 0)) * w * sign;
      const depress = -CONFIDENT.shoulderDepressDeg * w * sign;
      if (sh) {
        t.rotate(h, `${s}Shoulder`, UP, retract);
        t.rotate(h, `${s}Shoulder`, FWD, this.raiseShoulders ? this.shoulderRaise * sign : depress);
      }
      if (this.raiseShoulders) {
        // §2C.19 : le bras compense l'élévation (direction conservée) puis s'écarte.
        if (arm) t.rotate(h, `${s}UpperArm`, FWD, (CONFIDENT.armAbductDeg * w * gestureFade - (sh ? this.shoulderRaise : 0)) * sign);
        this.relaxFingers(t, h, s, w, delta);
        continue;
      }
      // Le bras suit l'épaule (recul : léger pivot vers l'extérieur de l'avant-bras) ;
      // l'abduction compense d'abord l'abaissement de la clavicule. Pas de
      // contre-rotation : elle tournerait avec l'épaule animée par le clip.
      if (arm) t.rotate(h, `${s}UpperArm`, FWD, (CONFIDENT.armAbductDeg + (sh ? CONFIDENT.shoulderDepressDeg : 0)) * w * (1 - THREE.MathUtils.clamp(gestureWeight, 0, 1)) * sign);
      this.relaxFingers(t, h, s, w, delta);
    }
  }

  /** IK à deux os : cheville ramenée sur `target`, pied à son orientation d'origine. */
  private solveLeg(t: BoneTweaks, h: Humanoid, s: 'left' | 'right', target: THREE.Vector3, footQuat: THREE.Quaternion, left: THREE.Vector3, delta: number): void {
    const up = h.getNormalizedBoneNode(`${s}UpperLeg`);
    const low = h.getNormalizedBoneNode(`${s}LowerLeg`);
    const foot = h.getNormalizedBoneNode(`${s}Foot`);
    if (!up || !low || !foot) return;
    const P = (o: THREE.Object3D) => { o.updateWorldMatrix(true, false); return o.getWorldPosition(new THREE.Vector3()); };
    const A = P(up), B = P(low), C = P(foot);
    const a = A.distanceTo(B), b = B.distanceTo(C);
    const cur = interiorAngleDeg(a, b, A.distanceTo(C));
    const want = interiorAngleDeg(a, b, A.distanceTo(target));
    // Charnière : axe latéral du bassin (+ = flexion, tibia vers l'arrière). Le produit
    // vectoriel cuisse × tibia est instable près de l'extension (axe qui bascule).
    const axis = left;
    // flexion ajoutée lissée (près de l'extension, l'angle varie vite avec la distance)
    const knee = approachLinear(this.joint.get(`${s}:knee`) ?? 0, cur - want, CONFIDENT_ADAPTIVE_RATE_DEG_S, delta);
    this.joint.set(`${s}:knee`, knee);
    t.rotateWorld(low, axis, knee);
    const C2 = P(foot);
    const v1 = C2.sub(A).normalize(), v2 = target.clone().sub(A).normalize();
    t.rotateWorldQuat(up, new THREE.Quaternion().setFromUnitVectors(v1, v2));
    t.setWorldQuat(foot, footQuat);
  }

  /**
   * Doigts : écart réduit, MCP et PIP rapprochés d'une flexion visée commune.
   * Rig normalisé : au repos les doigts suivent ±X (gauche +X), la flexion
   * (vers la paume, −Y) tourne autour de Z (gauche −Z, droite +Z), l'écart
   * autour de Y. Angles lus sur les quaternions locaux, rotations locales
   * post-multipliées (axes constants : aucun couplage avec le clip).
   */
  private relaxFingers(t: BoneTweaks, h: Humanoid, s: 'left' | 'right', w: number, delta: number): void {
    const side = s === 'left' ? 1 : -1;
    const along = new THREE.Vector3(side, 0, 0);
    const flexAxis = new THREE.Vector3(0, 0, -side);
    const dirOf = (node: THREE.Object3D) => along.clone().applyQuaternion(node.quaternion);
    const f = FINGERS.map((name) => {
      const p = h.getNormalizedBoneNode(`${s}${name}Proximal` as VRMHumanBoneName);
      const i = h.getNormalizedBoneNode(`${s}${name}Intermediate` as VRMHumanBoneName);
      const d = h.getNormalizedBoneNode(`${s}${name}Distal` as VRMHumanBoneName);
      if (!p || !i || !d) return null;
      const dp = dirOf(p);
      return { name, mcp: signedAngleAboutDeg(along, dp, flexAxis), pip: signedAngleAboutDeg(along, dirOf(i), flexAxis), spread: signedAngleAboutDeg(along, dp, UP) };
    });
    if (f.some((x) => x === null)) return;
    const F = f as NonNullable<(typeof f)[number]>[];
    const cap = CONFIDENT.fingerMaxDeltaDeg;
    const clampD = (v: number) => THREE.MathUtils.clamp(v, -cap, cap);
    // Valeur ajoutée (poids compris) lissée à CONFIDENT_ADAPTIVE_RATE_DEG_S par articulation.
    const step = (key: string, target: number) => {
      const v = approachLinear(this.joint.get(key) ?? 0, target * w, CONFIDENT_ADAPTIVE_RATE_DEG_S, delta);
      this.joint.set(key, v);
      return v;
    };
    // Proximale : écart et flexion lissés ensemble (norme du pas <= plafond).
    const step2 = (key: string, ta: number, tb: number): [number, number] => {
      const a0 = this.joint.get(key + ':spread') ?? 0, b0 = this.joint.get(key + ':mcp') ?? 0;
      const da = ta * w - a0, db = tb * w - b0;
      const n = Math.hypot(da, db), max = CONFIDENT_ADAPTIVE_RATE_DEG_S * Math.max(0, delta);
      const k = n > max ? max / n : 1;
      this.joint.set(key + ':spread', a0 + da * k);
      this.joint.set(key + ':mcp', b0 + db * k);
      return [a0 + da * k, b0 + db * k];
    };
    const midSpread = F[1].spread;
    // sens de l'éventail (index d'un côté du majeur, auriculaire de l'autre)
    const fan = Math.sign(F[0].spread - F[3].spread) || 1;
    for (const x of F) {
      const key = `${s}${x.name}`;
      const k = FINGERS.indexOf(x.name);
      const spread = x === F[1] ? 0 : clampD(midSpread + fan * CONFIDENT.fingerSpreadOffsetsDeg[k] - x.spread);
      const addPip = step(key + ':pip', clampD(CONFIDENT.fingerPipDeg - x.pip));
      const [addSpread, addMcp] = step2(key, spread, clampD(CONFIDENT.fingerMcpDeg - x.mcp));
      t.rotate(h, `${s}${x.name}Proximal` as VRMHumanBoneName, UP, addSpread);
      t.rotate(h, `${s}${x.name}Proximal` as VRMHumanBoneName, flexAxis, addMcp);
      t.rotate(h, `${s}${x.name}Intermediate` as VRMHumanBoneName, flexAxis, addPip);
      t.rotate(h, `${s}${x.name}Distal` as VRMHumanBoneName, flexAxis, addPip * 0.6);
    }
  }
}
