// NEXORA — dégagement du visage et de l'avatar entier (switch ?adaptframe=0 pour désactiver).
// Quand le panneau de chat (à droite, plan large) recouvre l'avatar, la vue est corrigée :
//  - si la tête est recouverte et que l'avatar tient à côté du chat : la vue glisse (setViewOffset)
//    pour ramener la tête au centre de la zone libre à gauche du chat ;
//  - si l'avatar entier ne tient pas dans la zone libre (marge de 16 px) : le champ de vision
//    s'élargit juste assez pour qu'il tienne, puis la boîte est centrée dans la zone libre.
// Sans recouvrement ni débordement, la caméra n'est pas touchée : le rendu reste identique.
import * as THREE from 'three';

export interface ScreenRect { left: number; top: number; width: number; height: number }
export interface ScreenPoint { x: number; y: number }
export interface ScreenSpan { x: number; width: number }

/** Marge minimale entre l'avatar et le bord de la zone libre / du chat (px). */
export const FRAME_MARGIN_PX = 16;

/** Zone libre à gauche du chat (null si le chat n'est pas posé à droite, ex. colonne étroite). */
export function freeZone(canvas: ScreenRect, chat: ScreenRect | null): { left: number; width: number } | null {
  if (!chat || chat.width <= 0 || chat.height <= 0) return null;
  if (chat.width > canvas.width * 0.6) return null;
  if (chat.left <= canvas.left + canvas.width * 0.4) return null;
  return { left: canvas.left, width: chat.left - canvas.left };
}

/**
 * Décalage horizontal (px écran, > 0 = la vue glisse à droite, donc le visage va à gauche) pour
 * dégager la tête du chat, ou 0. Hors périmètre (renvoie 0) : chat en colonne, tête hors du chat.
 */
export function faceShiftPx(head: ScreenPoint | null, canvas: ScreenRect, chat: ScreenRect | null): number {
  const zone = freeZone(canvas, chat);
  if (!head || !chat || !zone) return 0;
  const covered = head.x >= chat.left && head.x <= chat.left + chat.width
    && head.y >= chat.top && head.y <= chat.top + chat.height;
  if (!covered) return 0;
  return head.x - (zone.left + zone.width / 2);
}

/**
 * Borne le décalage pour que la boîte de l'avatar ne sorte pas à gauche du canvas
 * (à 1024 px le corps est plus large que la zone libre : on dégage le visage autant que possible).
 */
export function clampShiftPx(shiftPx: number, bboxLeft: number | null, canvasLeft: number): number {
  if (shiftPx <= 0 || bboxLeft === null) return shiftPx;
  return Math.max(0, Math.min(shiftPx, bboxLeft - canvasLeft));
}

/**
 * Champ de vision (degrés) pour que l'avatar de largeur `bboxWidth` (au champ de base) tienne dans
 * `zoneWidth` avec la marge. Un champ plus grand réduit l'avatar : tan(fov/2) ∝ taille apparente.
 * Renvoie le champ de base si l'avatar tient déjà.
 */
export function fovForFit(baseFovDeg: number, bboxWidth: number, zoneWidth: number, marginPx = FRAME_MARGIN_PX): number {
  const available = zoneWidth - 2 * marginPx;
  if (available <= 0 || bboxWidth <= available) return baseFovDeg;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(baseFovDeg / 2)) * (bboxWidth / available);
  return THREE.MathUtils.radToDeg(2 * Math.atan(tanHalf));
}

/** Décalage (px) qui centre une boîte de bord gauche `x` et de largeur `width` dans la zone. */
export function centerShiftPx(span: ScreenSpan, zone: { left: number; width: number }): number {
  return span.x + span.width / 2 - (zone.left + zone.width / 2);
}

/** Décalage de vue et champ appliqués, pour les retrouver à l'image suivante. */
interface Applied { x: number; y: number; shiftPx: number; fov: number | null; baseFov: number }

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

export class FaceClearance {
  private applied: Applied | null = null;

  /**
   * À appeler une fois par image, après la caméra et avant le rendu.
   * `headAt` : position écran de la tête ; `bboxAt` : bord gauche et largeur de la boîte de l'avatar ;
   * `chatRect` : rectangle du panneau de chat (ou null).
   */
  update(camera: THREE.PerspectiveCamera, canvas: ScreenRect, headAt: () => ScreenPoint | null,
    chatRect: ScreenRect | null, bboxAt: () => ScreenSpan | null): void {
    const zone = freeZone(canvas, chatRect);
    const v = camera.view;
    const enabled = !!(v && v.enabled);
    const curX = enabled ? (2 * v.offsetX) / v.fullWidth : 0;
    const curY = enabled ? (2 * v.offsetY) / v.fullHeight : 0;
    const a = this.applied;
    const owned = a !== null && enabled && near(curX, a.x) && near(curY, a.y)
      && (a.fov === null || near(camera.fov, a.fov));

    // Chemin rapide : rien de notre fait, et ni recouvrement de la tête ni débordement de l'avatar.
    // La caméra n'est pas modifiée (rendu identique).
    if (!owned) {
      camera.updateMatrixWorld();
      const head = headAt();
      const span = bboxAt();
      const headCovered = faceShiftPx(head, canvas, chatRect) !== 0;
      const overflows = zone !== null && span !== null && span.width > zone.width - 2 * FRAME_MARGIN_PX;
      if (!headCovered && !overflows) return;
    }

    // Chemin complet : on revient d'abord à la vue de base (décalage et champ de la caméra d'origine).
    const baseX = owned ? a.x - (2 * a.shiftPx) / canvas.width : curX;
    const baseY = owned ? a.y : curY;
    const baseFov = owned && a.fov !== null ? a.baseFov : camera.fov;
    if (owned) {
      this.setView(camera, canvas, baseX, baseY);
      camera.fov = baseFov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();

    // Mesures au champ de base.
    const span0 = bboxAt();
    const fits = zone === null || span0 === null || span0.width <= zone.width - 2 * FRAME_MARGIN_PX;
    if (zone === null) {
      this.restore(camera, canvas, baseX, baseY, baseFov);
      this.applied = null;
      return;
    }
    const fovApplied = fits || span0 === null ? baseFov : fovForFit(baseFov, span0.width, zone.width);
    if (!near(fovApplied, baseFov)) {
      camera.fov = fovApplied;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld();

    // Décalage : centrer la boîte si elle a fallu être réduite, sinon dégager la tête.
    const span1 = bboxAt();
    const head1 = headAt();
    let shiftPx = 0;
    if (!fits && span1 !== null) shiftPx = centerShiftPx(span1, zone);
    else shiftPx = clampShiftPx(faceShiftPx(head1, canvas, chatRect), span1 ? span1.x : null, canvas.left);

    if (shiftPx === 0 && near(fovApplied, baseFov)) {
      this.restore(camera, canvas, baseX, baseY, baseFov);
      this.applied = null;
      return;
    }
    const nextX = baseX + (2 * shiftPx) / canvas.width;
    this.setView(camera, canvas, nextX, baseY);
    this.applied = {
      x: nextX, y: baseY, shiftPx, baseFov,
      fov: near(fovApplied, baseFov) ? null : fovApplied,
    };
  }

  private restore(camera: THREE.PerspectiveCamera, canvas: ScreenRect, x: number, y: number, fov: number): void {
    this.setView(camera, canvas, x, y);
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }

  private setView(camera: THREE.PerspectiveCamera, canvas: ScreenRect, ndcX: number, ndcY: number): void {
    const offX = (ndcX * canvas.width) / 2;
    const offY = (ndcY * canvas.height) / 2;
    if (offX === 0 && offY === 0) camera.clearViewOffset();
    else camera.setViewOffset(canvas.width, canvas.height, offX, offY, canvas.width, canvas.height);
    camera.updateProjectionMatrix();
  }
}
