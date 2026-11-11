// NEXORA — dégagement du visage (switch ?adaptframe=0 pour désactiver).
// Quand le panneau de chat (à droite, plan large) recouvre la tête de l'avatar, la vue caméra
// est décalée (setViewOffset) pour ramener la tête au centre de la zone libre à gauche du chat.
// Sinon la caméra n'est pas touchée : le rendu reste identique à l'ancien.
import * as THREE from 'three';

export interface ScreenRect { left: number; top: number; width: number; height: number }
export interface ScreenPoint { x: number; y: number }

/**
 * Décalage horizontal (px écran, > 0 = la vue doit glisser vers la droite, donc le visage vers la
 * gauche) pour dégager la tête du chat, ou 0 si rien à faire.
 * Hors périmètre (renvoie 0) : chat en colonne (étroit, chat en bas), chat non posé à droite, tête hors du chat.
 */
export function faceShiftPx(head: ScreenPoint | null, canvas: ScreenRect, chat: ScreenRect | null): number {
  if (!head || !chat || chat.width <= 0 || chat.height <= 0) return 0;
  if (chat.width > canvas.width * 0.6) return 0;
  if (chat.left <= canvas.left + canvas.width * 0.4) return 0;
  const covered = head.x >= chat.left && head.x <= chat.left + chat.width
    && head.y >= chat.top && head.y <= chat.top + chat.height;
  if (!covered) return 0;
  const target = canvas.left + (chat.left - canvas.left) / 2;
  return head.x - target;
}

/**
 * Borne le décalage pour que la boîte englobante de l'avatar ne sorte pas à gauche du canvas
 * (à 1024 px le corps est plus large que la zone libre : on dégage le visage autant que possible).
 */
export function clampShiftPx(shiftPx: number, bboxLeft: number | null, canvasLeft: number): number {
  if (shiftPx <= 0 || bboxLeft === null) return shiftPx;
  return Math.max(0, Math.min(shiftPx, bboxLeft - canvasLeft));
}

/** Décalage de vue appliqué (en coordonnées normalisées), pour le retrouver à l'image suivante. */
interface Applied { x: number; y: number; shiftPx: number }

export class FaceClearance {
  private applied: Applied | null = null;

  /**
   * À appeler une fois par image, après la caméra et avant le rendu. `headAt` donne la position écran
   * de la tête avec la caméra courante ; `chatRect` le rectangle du panneau de chat (ou null).
   */
  update(camera: THREE.PerspectiveCamera, canvas: ScreenRect, headAt: () => ScreenPoint | null, chatRect: ScreenRect | null, bboxLeftAt: () => number | null = () => null): void {
    const v = camera.view;
    const enabled = !!(v && v.enabled);
    const curX = enabled ? (2 * v.offsetX) / v.fullWidth : 0;
    const curY = enabled ? (2 * v.offsetY) / v.fullHeight : 0;
    const a = this.applied;
    // Décalage encore présent de notre fait ? Sinon, la vue courante (carte d'accueil, etc.) est la base.
    const owned = a !== null && enabled && Math.abs(curX - a.x) < 1e-9 && Math.abs(curY - a.y) < 1e-9;
    const baseX = owned ? a.x - (2 * a.shiftPx) / canvas.width : curX;
    const baseY = owned ? a.y : curY;

    camera.updateMatrixWorld();
    const headNow = headAt();
    // Position de la tête sans notre décalage : la projection est linéaire, donc on le retire.
    const headBase = headNow && owned ? { x: headNow.x + a.shiftPx, y: headNow.y } : headNow;
    const bboxNow = bboxLeftAt();
    const bboxBaseLeft = bboxNow !== null && owned ? bboxNow + a.shiftPx : bboxNow;
    const shiftPx = clampShiftPx(faceShiftPx(headBase, canvas, chatRect), bboxBaseLeft, canvas.left);

    if (shiftPx === 0) {
      if (owned) {
        this.setOffset(camera, canvas, baseX, baseY);
        this.applied = null;
      }
      return;
    }
    const nextX = baseX + (2 * shiftPx) / canvas.width;
    this.setOffset(camera, canvas, nextX, baseY);
    this.applied = { x: nextX, y: baseY, shiftPx };
  }

  private setOffset(camera: THREE.PerspectiveCamera, canvas: ScreenRect, ndcX: number, ndcY: number): void {
    const offX = (ndcX * canvas.width) / 2;
    const offY = (ndcY * canvas.height) / 2;
    if (offX === 0 && offY === 0) camera.clearViewOffset();
    else camera.setViewOffset(canvas.width, canvas.height, offX, offY, canvas.width, canvas.height);
    camera.updateProjectionMatrix();
  }
}
