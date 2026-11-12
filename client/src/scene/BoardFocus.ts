// FIX.2 (B1) / FIX.2b (point 1) — plan « tableau » : quand un tableau est écrit, la focale se rapproche en douceur
// (0,8 s) et le décalage de vue place la zone de texte à droite de l'espace libre, la tutrice entière à gauche.
// Le cadrage (zoom, décalage) est calculé UNE SEULE FOIS à l'entrée (et à chaque nouveau tableau ou changement de
// taille de fenêtre), à partir d'une silhouette de référence prise en pose de repos ; il est ensuite figé : les
// gestes de parole ne le font plus bouger. Le zoom se fait par la focale ; la pose de la caméra n'est pas modifiée
// (le push-in et la dérive sont suspendus par la scène pendant le plan). Sans tableau, la caméra est restaurée.
import * as THREE from 'three';
import { ROOM_BOARD } from '../config.js';
import { CANVAS, TEXT_AREA } from '../board/boardLayout.js';
import { freeZone, type ScreenRect } from './faceClearance.js';
import { easeBoardFocus, planBoardView, stepBoardFocus, BOARD_FOCUS_MARGIN_PX, BOARD_FOCUS_AVATAR_MARGIN_PX, BOARD_FOCUS_MAX_ZOOM, type BoardView } from './boardFocusMath.js';

/** Décalage vertical du plan (fraction de la hauteur) : fait descendre le mur et le logo du tableau dans le cadre. */
export const BOARD_FOCUS_DY_RATIO = 0.17;

export interface SilhouetteBox { left: number; right: number }

export interface BoardFocusInfo {
  active: boolean;
  progress: number;
  zoom: number;
  shift: number;
  dy: number;
  constrained: boolean;
  /** Nombre de calculs du cadrage depuis le départ (un seul par entrée dans le plan, sauf nouveau tableau ou redimensionnement). */
  plans: number;
}

export class BoardFocus {
  private target: 0 | 1 = 0;
  private progress = 0;
  private baseFov: number | null = null;
  private engaged = false;
  private plan: BoardView | null = null;
  private planKey = '';
  private replan = false;
  private refBox: SilhouetteBox | null = null;
  private plans = 0;
  private info: BoardFocusInfo = { active: false, progress: 0, zoom: 1, shift: 0, dy: 0, constrained: false, plans: 0 };
  private readonly v = new THREE.Vector3();

  /** Plan tableau demandé (true) ou retour au cadrage normal (false). Un nouveau tableau recalcule le cadrage. */
  setActive(on: boolean): void {
    this.target = on ? 1 : 0;
    if (on) this.replan = true;
    this.info = { ...this.info, active: on };
  }

  /** Vrai pendant la transition et tant que le plan tableau est actif : la scène suspend alors le parallaxe. */
  isEngaged(): boolean {
    return this.target === 1 || this.progress > 0;
  }

  getInfo(): BoardFocusInfo {
    return { ...this.info, progress: this.progress, plans: this.plans };
  }

  /**
   * Met à jour la caméra. À appeler après les autres mises à jour de pose de la trame.
   * canvas, chat : rectangles écran (CSS px). avatar() : silhouette courante de la tutrice (ou null).
   * atRest : vrai quand la tutrice est en pose de repos (sa silhouette sert alors de référence).
   */
  update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    canvas: ScreenRect,
    chat: ScreenRect | null,
    mesh: THREE.Object3D,
    avatar: () => SilhouetteBox | null,
    atRest = false,
  ): void {
    // Silhouette de référence : prise dès que la tutrice est au repos, même hors plan (sinon l'entrée pendant la parole n'en aurait pas).
    if (atRest) {
      // Mesure dans la vue de base (sans décalage ni champ de vision du recentrage visage), puis restauration exacte.
      const savedFov = camera.fov;
      const v = camera.view;
      const savedView = v && v.enabled ? { ...v } : null;
      camera.clearViewOffset();
      camera.fov = this.baseFov ?? savedFov;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      const rest = avatar();
      camera.fov = savedFov;
      if (savedView) camera.setViewOffset(savedView.fullWidth, savedView.fullHeight, savedView.offsetX, savedView.offsetY, savedView.width, savedView.height);
      else camera.clearViewOffset();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      if (rest) this.refBox = rest;
    }
    this.progress = stepBoardFocus(this.progress, this.target, dt);
    if (!this.engaged && this.progress === 0) {
      this.info = { ...this.info, zoom: 1, shift: 0, dy: 0, constrained: false, plans: this.plans };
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
      this.plan = null;
      this.replan = false;
      this.info = { ...this.info, zoom: 1, shift: 0, dy: 0, constrained: false, plans: this.plans };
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

    const box = avatar();
    const W = canvas.width;
    const H = canvas.height;
    const key = `${W}x${H}`;

    if (!this.plan || this.replan || this.planKey !== key) {
      const ref = this.refBox ?? box;
      camera.fov = baseFov;
      camera.clearViewOffset();
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      const corners = this.textCorners(mesh).map((p) => this.project(camera, p, W, H));
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      this.plan = planBoardView({
        textLeft: Math.min(...xs),
        textRight: Math.max(...xs),
        textHeight: Math.max(...ys) - Math.min(...ys),
        avatarLeft: ref ? ref.left - canvas.left : null,
        avatarRight: ref ? ref.right - canvas.left : null,
        freeLeft: 0,
        freeRight: free.left + free.width - canvas.left,
        centerX: W / 2,
        availableHeight: H * 0.88,
        margin: BOARD_FOCUS_MARGIN_PX,
        avatarMargin: BOARD_FOCUS_AVATAR_MARGIN_PX,
        maxZoom: BOARD_FOCUS_MAX_ZOOM,
      });
      this.planKey = key;
      this.replan = false;
      this.plans += 1;
    }

    // Transition : zoom, décalage et descente progressent ensemble, avec une courbe douce. Le cadrage reste celui du calcul.
    const e = easeBoardFocus(this.progress);
    const zoom = 1 + (this.plan.zoom - 1) * e;
    const shift = this.plan.shift * e;
    const dy = Math.round(H * BOARD_FOCUS_DY_RATIO) * e;
    camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) / zoom));
    // Un point de l'image à X apparaît en X − ox : on veut un déplacement de +shift (droite) et +dy (bas).
    if (Math.abs(shift) < 1e-6 && Math.abs(dy) < 1e-6) camera.clearViewOffset();
    else camera.setViewOffset(W, H, -shift, -dy, W, H);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    this.info = { active: this.target === 1, progress: this.progress, zoom, shift, dy, constrained: this.plan.constrained, plans: this.plans };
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
