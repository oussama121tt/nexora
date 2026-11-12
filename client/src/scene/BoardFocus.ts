// FIX.2 (B1) — plan « tableau » : quand un tableau est écrit, la focale se rapproche en douceur (0,8 s) et le
// décalage de vue place la zone de texte à droite de l'espace libre, la tutrice entière à gauche du texte.
// Le zoom se fait par la focale (pas par déplacement de la caméra) : la tutrice et le tableau gardent leurs
// proportions. La pose de la caméra n'est pas modifiée ; l'étudiant peut toujours tourner la caméra.
// Sans tableau (ou au retour), la caméra est restaurée exactement.
import * as THREE from 'three';
import { ROOM_BOARD } from '../config.js';
import { CANVAS, TEXT_AREA } from '../board/boardLayout.js';
import { freeZone, type ScreenRect } from './faceClearance.js';
import { easeBoardFocus, planBoardView, stepBoardFocus, BOARD_FOCUS_MARGIN_PX, BOARD_FOCUS_MAX_ZOOM, type BoardView } from './boardFocusMath.js';

export interface BoardFocusInfo {
  active: boolean;
  progress: number;
  zoom: number;
  shift: number;
  constrained: boolean;
  /** Entrées du cadrage (débogage) : positions au zoom 1, px du canevas. */
  inputs?: { textLeft: number; textRight: number; avatarLeft: number | null; avatarRight: number | null; freeRight: number };
}

export class BoardFocus {
  private target: 0 | 1 = 0;
  private progress = 0;
  private baseFov: number | null = null;
  private engaged = false;
  private info: BoardFocusInfo = { active: false, progress: 0, zoom: 1, shift: 0, constrained: false };
  private readonly v = new THREE.Vector3();

  /** Plan tableau demandé (true) ou retour au cadrage normal (false). */
  setActive(on: boolean): void {
    this.target = on ? 1 : 0;
    this.info = { ...this.info, active: on };
  }

  /** Vrai pendant la transition et tant que le plan tableau est actif (le recentrage visage est suspendu). */
  isEngaged(): boolean {
    return this.target === 1 || this.progress > 0;
  }

  getInfo(): BoardFocusInfo {
    return { ...this.info, progress: this.progress };
  }

  /**
   * Met à jour la caméra. À appeler après les autres mises à jour de pose de la trame (cadrage, parallaxe, orbite).
   * canvas et chat : rectangles écran (CSS px). avatar : boîte écran de la tutrice (ou null). mesh : le tableau.
   */
  update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    canvas: ScreenRect,
    chat: ScreenRect | null,
    mesh: THREE.Object3D,
    avatar: () => { left: number; right: number } | null,
  ): void {
    this.progress = stepBoardFocus(this.progress, this.target, dt);
    if (!this.engaged && this.progress === 0) {
      this.info = { ...this.info, zoom: 1, shift: 0, constrained: false };
      return;
    }
    if (!this.engaged) {
      this.engaged = true;
      this.baseFov = camera.fov;
    }
    const baseFov = this.baseFov ?? camera.fov;
    const restore = (): void => {
      camera.fov = baseFov;
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
      this.engaged = false;
      this.baseFov = null;
      this.info = { ...this.info, zoom: 1, shift: 0, constrained: false };
    };
    if (this.progress === 0) {
      restore();
      return;
    }
    const free = freeZone(canvas, chat);
    if (!free) {
      restore();
      return;
    }

    // Mesures au zoom 1 (pose de base, sans décalage).
    camera.fov = baseFov;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    const W = canvas.width;
    const H = canvas.height;
    const corners = this.textCorners(mesh).map((p) => this.project(camera, p, W, H));
    const xs = corners.map((c) => c.x);
    const ys = corners.map((c) => c.y);
    const textLeft = Math.min(...xs);
    const textRight = Math.max(...xs);
    const textHeight = Math.max(...ys) - Math.min(...ys);
    const box = avatar();
    const plan: BoardView = planBoardView({
      textLeft,
      textRight,
      textHeight,
      avatarLeft: box ? box.left - canvas.left : null,
      avatarRight: box ? box.right - canvas.left : null,
      freeLeft: 0,
      freeRight: free.left + free.width - canvas.left,
      centerX: W / 2,
      availableHeight: H * 0.88,
      margin: BOARD_FOCUS_MARGIN_PX,
      maxZoom: BOARD_FOCUS_MAX_ZOOM,
    });

    // Transition : zoom et décalage progressent ensemble, avec une courbe douce.
    const e = easeBoardFocus(this.progress);
    const zoom = 1 + (plan.zoom - 1) * e;
    const shift = plan.shift * e;
    camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) / zoom));
    // Décalage : un point de l'image à X apparaît en X − ox ; on veut un déplacement de +shift.
    if (Math.abs(shift) < 1e-6) camera.clearViewOffset();
    else camera.setViewOffset(W, H, -shift, 0, W, H);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    this.info = {
      active: this.target === 1, progress: this.progress, zoom, shift, constrained: plan.constrained,
      inputs: { textLeft, textRight, avatarLeft: box ? box.left - canvas.left : null, avatarRight: box ? box.right - canvas.left : null, freeRight: free.left + free.width - canvas.left },
    };
  }

  /** Quatre coins de la zone de texte (monde) : haut-gauche, haut-droite, bas-droite, bas-gauche. */
  private textCorners(mesh: THREE.Object3D): THREE.Vector3[] {
    const toLocal = (x: number, y: number) => new THREE.Vector3(
      (x / CANVAS.width - 0.5) * ROOM_BOARD.width, (0.5 - y / CANVAS.height) * ROOM_BOARD.height, 0,
    );
    const pts = [
      toLocal(TEXT_AREA.left, TEXT_AREA.top),
      toLocal(TEXT_AREA.right, TEXT_AREA.top),
      toLocal(TEXT_AREA.right, TEXT_AREA.bottom),
      toLocal(TEXT_AREA.left, TEXT_AREA.bottom),
    ];
    return pts.map((p) => mesh.localToWorld(p));
  }

  /** Coordonnées écran (px dans le canevas, origine en haut à gauche) d'un point du monde. */
  private project(camera: THREE.PerspectiveCamera, p: THREE.Vector3, W: number, H: number): THREE.Vector2 {
    this.v.copy(p).project(camera);
    return new THREE.Vector2(((this.v.x + 1) / 2) * W, ((1 - this.v.y) / 2) * H);
  }
}
