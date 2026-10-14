import * as THREE from 'three';
import type { VRMHumanoid, VRMHumanBoneName } from '@pixiv/three-vrm';

/**
 * NEXORA-FIX2 §2B.2 — garde-fou de pose, APRÈS le mixer et AVANT vrm.update
 * (ordre : mixer -> PoseLimiter -> vrm.update -> GroundLock).
 *
 * Le limiteur local ne contenait pas l'inclinaison cumulée du tronc (M3) :
 * la tête est donc clampée en ORIENTATION MONDE (mêmes formules que l'audit
 * §2.6 : forward = +Z local de l'os head en monde ; pitch = asin(forward.y),
 * positif vers le haut ; yaw = atan2(forward.x, forward.z) ; roll =
 * atan2(-up.x, up.y)) :
 * - pitch -18..+12°, |yaw| <= 30° (45° pour point-board/present-board),
 *   |roll| <= 12°, genou doux (excès compressé ×0.2) et amortissement
 *   (passe-bas 15/s sur la cible, déterministe à dt fixe) ;
 * - résolution neck (40 %) + head (reste) en local ;
 * - colonne légère vs repos : pitch |12°|, roll |8°| (yaw torse |35°|/45°).
 * S'applique aux moods ET aux gestes ponctuels (tout passe par update()).
 */
const HEAD_PITCH_MIN = THREE.MathUtils.degToRad(-18);
const HEAD_PITCH_MAX = THREE.MathUtils.degToRad(12);
const HEAD_YAW_MAX = THREE.MathUtils.degToRad(30);
const HEAD_YAW_BOARD_MAX = THREE.MathUtils.degToRad(45);
const HEAD_ROLL_MAX = THREE.MathUtils.degToRad(12);
const SPINE_PITCH_MAX = THREE.MathUtils.degToRad(12);
const SPINE_ROLL_MAX = THREE.MathUtils.degToRad(8);
const TORSO_YAW_MAX = THREE.MathUtils.degToRad(35);
const TORSO_YAW_BOARD_MAX = THREE.MathUtils.degToRad(45);
const SOFT_KNEE = 0.2;
const DAMPING_RATE = 15;
const NECK_SHARE = 0.4;

const TORSO_BONES: VRMHumanBoneName[] = ['hips', 'spine', 'chest', 'upperChest'];

function softClamp(v: number, lo: number, hi: number): number {
  if (v > hi) return hi + (v - hi) * SOFT_KNEE;
  if (v < lo) return lo + (v - lo) * SOFT_KNEE;
  return v;
}

function softClampSym(v: number, maxAbs: number): number {
  const a = Math.abs(v);
  if (a <= maxAbs || !isFinite(maxAbs)) return v;
  return Math.sign(v) * (maxAbs + (a - maxAbs) * SOFT_KNEE);
}

function wrapPi(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

export class PoseLimiter {
  private last = new Map<string, THREE.Euler>();
  /** Cible monde lissée (pitch/yaw/roll) — amortissement §2B.2. */
  private smoothHead: THREE.Vector3 | null = null;

  limit(humanoid: VRMHumanoid, delta: number, activeTag: string | null): void {
    const board = activeTag === 'point-board' || activeTag === 'present-board';
    const head = humanoid.getNormalizedBoneNode('head');
    const neck = humanoid.getNormalizedBoneNode('neck');
    if (head && neck) {
      this.limitHeadWorld(head, neck, delta, board);
    }
    const torsoYawMax = board ? TORSO_YAW_BOARD_MAX : TORSO_YAW_MAX;
    for (const bone of TORSO_BONES) {
      this.clampBone(humanoid, bone, delta, SPINE_PITCH_MAX, torsoYawMax, SPINE_ROLL_MAX);
    }
  }

  private limitHeadWorld(head: THREE.Object3D, neck: THREE.Object3D, delta: number, board: boolean): void {
    head.updateWorldMatrix(true, false);
    const qHead = head.getWorldQuaternion(new THREE.Quaternion());
    if (qHead.lengthSq() < 1e-12) return;
    qHead.normalize();
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(qHead);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(qHead);
    if (![fwd.x, fwd.y, fwd.z, up.x, up.y].every(isFinite)) return;
    const cur = new THREE.Vector3(
      Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1)),
      Math.atan2(fwd.x, fwd.z),
      Math.atan2(-up.x, up.y)
    );
    const yawMax = board ? HEAD_YAW_BOARD_MAX : HEAD_YAW_MAX;
    const target = new THREE.Vector3(
      softClamp(cur.x, HEAD_PITCH_MIN, HEAD_PITCH_MAX),
      softClampSym(cur.y, yawMax),
      softClampSym(cur.z, HEAD_ROLL_MAX)
    );
    // Amortissement : passe-bas sur la cible (wrap yaw/roll).
    const k = 1 - Math.exp(-Math.max(0, delta) * DAMPING_RATE);
    if (!this.smoothHead) {
      this.smoothHead = target.clone();
    } else {
      this.smoothHead.set(
        this.smoothHead.x + (target.x - this.smoothHead.x) * k,
        this.smoothHead.y + wrapPi(target.y - this.smoothHead.y) * k,
        this.smoothHead.z + wrapPi(target.z - this.smoothHead.z) * k
      );
    }
    // Euler YXZ : x = -pitch (audit pitch positif = vers le haut, euler X
    // positif penche vers le bas), yaw puis roll conformes à l'audit.
    const qTarget = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(-this.smoothHead.x, this.smoothHead.y, this.smoothHead.z, 'YXZ')
    );
    // L'erreur des ancêtres (torse, clampé par ailleurs) est factorisée :
    // on ne répartit que le relatif cou/tête (40 % cou, reste tête).
    const qAnc = neck.parent
      ? neck.parent.getWorldQuaternion(new THREE.Quaternion())
      : new THREE.Quaternion();
    if (qAnc.lengthSq() < 1e-12) return;
    const rCur = neck.quaternion.clone().multiply(head.quaternion);
    const rTgt = qAnc.clone().invert().multiply(qTarget);
    const dRel = rTgt.clone().multiply(rCur.clone().invert());
    const neckLocal = neck.quaternion.clone();
    const neckNew = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), dRel, NECK_SHARE).multiply(neckLocal);
    neck.quaternion.copy(neckNew);
    // La tête absorbe exactement le résiduel (relatif, ancêtres exclus).
    head.quaternion.copy(neckNew.clone().invert().multiply(rTgt));
  }

  private clampBone(
    humanoid: VRMHumanoid,
    bone: VRMHumanBoneName,
    delta: number,
    pitchMaxAbs: number,
    yawMax: number,
    rollMaxAbs: number
  ): void {
    const node = humanoid.getNormalizedBoneNode(bone);
    if (!node) return;
    const tx = softClampSym(node.rotation.x, pitchMaxAbs);
    const ty = softClampSym(node.rotation.y, yawMax);
    const tz = softClampSym(node.rotation.z, rollMaxAbs);
    const prev = this.last.get(bone);
    const k = 1 - Math.exp(-Math.max(0, delta) * DAMPING_RATE);
    if (prev) {
      node.rotation.set(
        prev.x + (tx - prev.x) * k,
        prev.y + (ty - prev.y) * k,
        prev.z + (tz - prev.z) * k,
        node.rotation.order
      );
    } else {
      node.rotation.set(tx, ty, tz, node.rotation.order);
    }
    this.last.set(bone, node.rotation.clone());
  }

  reset(): void {
    this.last.clear();
    this.smoothHead = null;
  }
}
