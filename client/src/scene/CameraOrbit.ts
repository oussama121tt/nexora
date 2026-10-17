/**
 * NEXORA-FIX2 §2C.23 (étape 1a) — caméra libre : le parallaxe de la salle ne doit pas
 * écraser la caméra que l'utilisateur manipule.
 *
 * - Premier glisser, molette ou toucher (événement `start` d'OrbitControls) : parallaxe
 *   suspendu, il reste suspendu jusqu'au recentrage.
 * - « Recentrer » : retour en douceur (RECENTER_SECONDS) à la pose cadrée, puis reprise
 *   du parallaxe (fondu, sans saut : voir Classroom.setParallaxPaused).
 * - Changer de plan (ou recadrage) : reprise immédiate, la pose cadrée devient la référence.
 */
import * as THREE from 'three';

/** Durée du retour au cadrage (s). */
export const RECENTER_SECONDS = 0.8;

/** Partie de la salle utilisée par la caméra libre (implémentée par Classroom). */
export interface ParallaxControl {
  setParallaxPaused(paused: boolean): void;
  setCameraBasePosition(pos: THREE.Vector3): void;
}

export interface OrbitTargetLike {
  readonly target: THREE.Vector3;
}

interface Tween {
  t: number;
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
}

function smoothstep(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

export class CameraOrbit {
  private manual = false;
  private tween: Tween | null = null;
  private framedPos: THREE.Vector3 | null = null;
  private framedTarget: THREE.Vector3 | null = null;

  constructor(
    private readonly camera: THREE.Camera,
    private readonly controls: OrbitTargetLike,
    private readonly room: ParallaxControl,
  ) {}

  /** Vrai dès le premier geste utilisateur, jusqu'au prochain recentrage ou changement de plan. */
  isManual(): boolean {
    return this.manual;
  }

  isRecentering(): boolean {
    return this.tween !== null;
  }

  /** Pose cadrée (référence du recentrage), enregistrée par le cadrage. */
  setFramedPose(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.framedPos = pos.clone();
    this.framedTarget = target.clone();
  }

  /** Geste utilisateur : suspend le parallaxe (une seule fois, reste suspendu). */
  noteUserInteraction(): void {
    this.tween = null;
    if (this.manual) return;
    this.manual = true;
    this.room.setParallaxPaused(true);
  }

  /** « Recentrer » : retour animé à la pose cadrée, puis reprise du parallaxe. */
  recenter(): void {
    if (!this.framedPos || !this.framedTarget) return;
    if (!this.manual) return;
    this.tween = {
      t: 0,
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos: this.framedPos.clone(),
      toTarget: this.framedTarget.clone(),
    };
  }

  /** Reprise immédiate du parallaxe sur la pose cadrée (changement de plan, cadrage). */
  resume(): void {
    this.tween = null;
    this.manual = false;
    if (this.framedPos) this.room.setCameraBasePosition(this.framedPos);
    this.room.setParallaxPaused(false);
  }

  /** À appeler à chaque image, avant controls.update(). */
  update(delta: number): void {
    const tw = this.tween;
    if (!tw) return;
    tw.t = Math.min(1, tw.t + Math.max(0, delta) / RECENTER_SECONDS);
    const k = smoothstep(tw.t);
    this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
    this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
    if (tw.t >= 1) this.resume();
  }
}
