// FIX.2 (B1) — géométrie du plan « tableau » : fonctions pures (testées).
// Le zoom est choisi pour que la zone de texte tienne dans l'espace libre (à gauche du panneau de discussion)
// et dans la hauteur disponible, sans dépasser un zoom maximal.

/** Marge minimale entre le texte et le bord de l'espace libre (px). */
export const BOARD_FOCUS_MARGIN_PX = 16;
/** Marge entre le bord de l'espace libre et la tutrice (gestes de parole) : 60 px. */
export const BOARD_FOCUS_AVATAR_MARGIN_PX = 60;
/** Zoom maximal : au-delà, le plan devient trop serré pour la tutrice. */
export const BOARD_FOCUS_MAX_ZOOM = 2.2;
/** Durée de la transition vers le plan tableau (secondes). */
export const BOARD_FOCUS_TRANSITION_S = 0.8;

/**
 * Zoom (facteur d'agrandissement) : le plus grand qui fait tenir la zone de texte dans la largeur
 * libre et dans la hauteur disponible, borné par BOARD_FOCUS_MAX_ZOOM. Jamais inférieur à 1.
 */
export function computeBoardZoom(
  textWidthPx: number, textHeightPx: number, freeWidthPx: number, availableHeightPx: number,
  maxZoom: number = BOARD_FOCUS_MAX_ZOOM,
): number {
  if (textWidthPx <= 0 || textHeightPx <= 0) return 1;
  const fitWidth = (freeWidthPx - 2 * BOARD_FOCUS_MARGIN_PX) / textWidthPx;
  const fitHeight = availableHeightPx / textHeightPx;
  return Math.max(1, Math.min(maxZoom, fitWidth, fitHeight));
}

/** Progression douce 0 → 1 (smootherstep) : départ et arrivée sans à-coup. */
export function easeBoardFocus(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * x * (x * (x * 6 - 15) + 10);
}

/** Avance la progression vers sa cible, à vitesse constante (durée de transition). */
export function stepBoardFocus(progress: number, target: 0 | 1, dtSeconds: number, durationS: number = BOARD_FOCUS_TRANSITION_S): number {
  const dir = target === 1 ? 1 : -1;
  const next = progress + (dir * dtSeconds) / durationS;
  return Math.min(1, Math.max(0, next));
}

export interface BoardViewInput {
  /** Zone de texte, position au zoom 1 (px, repère du canevas de rendu). */
  textLeft: number;
  textRight: number;
  textHeight: number;
  /** Tutrice à l'écran au zoom 1 ; null si indisponible. */
  avatarLeft: number | null;
  avatarRight: number | null;
  /** Espace libre (à gauche du panneau) : bords et centre de l'agrandissement. */
  freeLeft: number;
  freeRight: number;
  centerX: number;
  availableHeight: number;
  margin: number;
  /** Marge côté tutrice (absorbe les gestes qui débordent la silhouette de repos). */
  avatarMargin?: number;
  maxZoom: number;
}

export interface BoardView {
  /** Facteur d'agrandissement (focale). */
  zoom: number;
  /** Décalage horizontal (px) appliqué après l'agrandissement. */
  shift: number;
  /** Vrai si aucun cadrage n'a satisfait toutes les contraintes : repli au zoom 1, texte à droite. */
  constrained: boolean;
}

/**
 * Cadrage du plan tableau : le plus fort agrandissement (par pas de 0,05, de maxZoom à 1) pour lequel
 * - le texte tient dans l'espace libre et dans la hauteur disponible,
 * - le texte est aligné sur le bord droit de l'espace libre (à la marge près),
 * - la tutrice est entière dans l'espace libre et placée à gauche du texte, avec la marge.
 * Agrandissement et décalage s'appliquent autour du centre de l'espace libre (cx).
 */
export function planBoardView(i: BoardViewInput): BoardView {
  const c = i.centerX;
  for (let z = i.maxZoom; z >= 1 - 1e-9; z = Math.round((z - 0.05) * 100) / 100) {
    if (i.textHeight * z > i.availableHeight) continue;
    const tr = c + (i.textRight - c) * z;
    const shift = i.freeRight - i.margin - tr;
    const textL = c + (i.textLeft - c) * z + shift;
    const textR = tr + shift;
    if (textR - textL > i.freeRight - i.freeLeft - 2 * i.margin) continue;
    if (i.avatarLeft !== null && i.avatarRight !== null) {
      const al = c + (i.avatarLeft - c) * z + shift;
      const ar = c + (i.avatarRight - c) * z + shift;
      const am = i.avatarMargin ?? i.margin;
      if (al < i.freeLeft + am) continue;
      if (ar > textL - i.margin) continue;
    }
    return { zoom: z, shift, constrained: false };
  }
  return { zoom: 1, shift: i.freeRight - i.margin - i.textRight, constrained: true };
}
