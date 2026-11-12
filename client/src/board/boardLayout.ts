// VOIX.1 (B2) — mise en page du tableau : lignes, retour à la ligne, mots-clés, réduction automatique.
// Fonctions pures : la mesure du texte est injectée (canevas réel côté rendu, mesure simple en test).
import type { BoardBlock } from './boardBlock.js';

/** Un bloc du tableau : une ligne de titre, un point, ou tout le code (ligne par ligne). */
export type BoardRow =
  | { kind: 'title'; text: string }
  | { kind: 'point'; text: string }
  | { kind: 'code'; lines: string[] };

/** Morceau de texte d'une ligne ; red = mot-clé (écrit entre ** … ** dans le bloc). */
export interface Token { text: string; red: boolean }

export type Measure = (text: string, sizePx: number, mono: boolean) => number;

/** Dimensions du canevas : même rapport que le tableau (5,0 × 1,3 m) ≈ 3,85 ; 4096 px de large. */
export const CANVAS = { width: 4096, height: 1065 } as const;

/** Zone d'écriture : la tutrice occupe la gauche, le texte la droite. */
export const TEXT_AREA = {
  left: Math.round(CANVAS.width * 0.5),
  right: Math.round(CANVAS.width * 0.5) + 1600,
  top: 90,
  bottom: CANVAS.height - 60,
} as const;

/** Code : au moins 80 % de la taille des points (FIX.2b). */
export const SIZES = { title: 130, point: 120, code: 120, minScale: 0.4, scaleStep: 0.05 } as const;
/** Lignes de code affichées au tableau 3D (le code complet reste dans « Voir le tableau »). */
export const BOARD_CODE_LINES_ON_BOARD = 5;

/** Lignes d'un bloc, dans l'ordre d'écriture (titre, points, code). */
export function boardRows(block: BoardBlock): BoardRow[] {
  const rows: BoardRow[] = [];
  if (block.title) rows.push({ kind: 'title', text: block.title });
  for (const p of block.points) rows.push({ kind: 'point', text: p });
  if (block.code.length > 0) {
    // Au plus 5 lignes au tableau 3D : si le code est plus long, 4 lignes puis « … ».
    const lines = block.code.length > BOARD_CODE_LINES_ON_BOARD
      ? [...block.code.slice(0, BOARD_CODE_LINES_ON_BOARD - 1), '…']
      : block.code;
    rows.push({ kind: 'code', lines });
  }
  return rows;
}

/** Découpe un texte en morceaux, avec les mots-clés entre ** … ** marqués. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const parts = text.split('**');
  parts.forEach((part, i) => {
    const red = i % 2 === 1;
    for (const word of part.split(/\s+/)) {
      if (word) tokens.push({ text: word, red });
    }
  });
  return tokens;
}

/** Retour à la ligne par mots ; un mot trop long est coupé par caractères. */
export function wrapTokens(tokens: Token[], maxWidth: number, sizePx: number, measure: Measure): Token[][] {
  const lines: Token[][] = [];
  let line: Token[] = [];
  let lineWidth = 0;
  const spaceWidth = measure(' ', sizePx, false);
  const widthOf = (t: Token) => measure(t.text, sizePx, false);
  for (const token of tokens) {
    let word = token;
    // Mot plus large que la zone : découpé en morceaux.
    while (widthOf(word) > maxWidth && word.text.length > 1) {
      const cut = Math.max(1, Math.floor((word.text.length * maxWidth) / widthOf(word)));
      const head = { text: word.text.slice(0, cut), red: word.red };
      if (line.length) { lines.push(line); line = []; lineWidth = 0; }
      lines.push([head]);
      word = { text: word.text.slice(cut), red: word.red };
    }
    const w = widthOf(word);
    const add = line.length ? spaceWidth + w : w;
    if (line.length && lineWidth + add > maxWidth) {
      lines.push(line);
      line = [word];
      lineWidth = w;
    } else {
      line.push(word);
      lineWidth += add;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

export interface PlacedText { kind: 'title' | 'point'; lines: Token[][]; sizePx: number; y: number; x: number; lineHeight: number }
export interface PlacedCode { kind: 'code'; lines: string[]; sizePx: number; y: number; x: number; lineHeight: number; boxHeight: number; boxWidth: number }
export type Placed = PlacedText | PlacedCode;

export interface Layout {
  /** Facteur appliqué aux tailles (1 = taille normale). */
  scale: number;
  placed: Placed[];
  /** Vrai si, même à la taille minimale, le contenu ne tient pas (cas improbable avec les limites du bloc). */
  overflow: boolean;
}

const LINE = 1.3;
const GAP = 22;
const CODE_PAD = 20;

/** Mise en page complète à une échelle donnée. */
function placeAt(rows: BoardRow[], scale: number, measure: Measure, area: typeof TEXT_AREA): { placed: Placed[]; height: number; fits: boolean } {
  const placed: Placed[] = [];
  const width = area.right - area.left;
  let y = area.top;
  let fits = true;
  for (const row of rows) {
    if (row.kind === 'code') {
      const size = Math.round(SIZES.code * scale);
      const lh = Math.round(size * LINE);
      const boxWidth = width;
      const boxHeight = row.lines.length * lh + CODE_PAD * 2;
      // Une ligne de code trop large : on ne la coupe pas, on réduit (fits = false).
      for (const l of row.lines) if (measure(l, size, true) > width - CODE_PAD * 2) fits = false;
      placed.push({ kind: 'code', lines: row.lines, sizePx: size, y, x: area.left, lineHeight: lh, boxHeight, boxWidth });
      y += boxHeight + GAP;
    } else {
      const size = Math.round((row.kind === 'title' ? SIZES.title : SIZES.point) * scale);
      const lh = Math.round(size * LINE);
      const lines = wrapTokens(tokenize(row.text), width - (row.kind === 'point' ? size : 0), size, measure);
      placed.push({ kind: row.kind, lines, sizePx: size, y, x: area.left + (row.kind === 'point' ? size : 0), lineHeight: lh });
      y += lines.length * lh + GAP;
    }
  }
  return { placed, height: y - GAP - area.top, fits };
}

/**
 * Taille unique du tableau : la plus grande échelle (1 → minScale) qui fait tenir tout le contenu
 * dans la zone, sans couper de texte. Un bloc qui déborde reste à minScale (overflow = true).
 */
export function layoutRows(rows: BoardRow[], measure: Measure, area: typeof TEXT_AREA = TEXT_AREA): Layout {
  const avail = area.bottom - area.top;
  for (let scale = 1; scale >= SIZES.minScale - 1e-9; scale = Math.round((scale - SIZES.scaleStep) * 100) / 100) {
    const { placed, height, fits } = placeAt(rows, scale, measure, area);
    if (fits && height <= avail) return { scale, placed, overflow: false };
  }
  const { placed } = placeAt(rows, SIZES.minScale, measure, area);
  return { scale: SIZES.minScale, placed, overflow: true };
}
