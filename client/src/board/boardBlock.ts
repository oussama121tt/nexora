// VOIX.1 (B1) — bloc « tableau » dans la réponse de la tutrice : [board] … [/board].
// Le bloc n'est jamais lu à voix haute ni affiché dans la discussion. Limites : titre 40 caractères,
// 4 points, 6 lignes de code (FIX.2 : points courts, lisibles au tableau 3D). Bloc mal formé ou trop long : ignoré sans erreur.

export interface BoardBlock {
  title: string;
  points: string[];
  code: string[];
}

export type BoardEvent =
  | { type: 'text'; value: string }
  | { type: 'board'; block: BoardBlock };

export const BOARD_LIMITS = {
  titleChars: 40,
  points: 4,
  pointChars: 60,
  codeLines: 6,
  codeChars: 120,
  /** Au-delà, le bloc est abandonné (son contenu n'est ni affiché ni lu). */
  maxBlockChars: 2000,
} as const;

const OPEN = '[board]';
const CLOSE = '[/board]';

function cut(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const slice = t.slice(0, max - 1);
  const space = slice.lastIndexOf(' ');
  return (space > max * 0.5 ? slice.slice(0, space) : slice).trimEnd() + '…';
}

/** Lit le contenu entre [board] et [/board]. Retourne null si rien d'utilisable. */
export function parseBoardBody(body: string): BoardBlock | null {
  const block: BoardBlock = { title: '', points: [], code: [] };
  let inCode = false;
  for (const raw of body.split(/\r?\n/)) {
    if (inCode) {
      if (block.code.length < BOARD_LIMITS.codeLines) block.code.push(raw.replace(/\s+$/, '').slice(0, BOARD_LIMITS.codeChars));
      continue;
    }
    const line = raw.trim();
    if (!line) continue;
    const codeMatch = /^code\s*:\s*(.*)$/i.exec(line);
    if (codeMatch) {
      inCode = true;
      if (codeMatch[1]) block.code.push(codeMatch[1].slice(0, BOARD_LIMITS.codeChars));
      continue;
    }
    const titleMatch = /^titre\s*:\s*(.*)$/i.exec(line);
    if (titleMatch) {
      if (!block.title) block.title = cut(titleMatch[1], BOARD_LIMITS.titleChars);
      continue;
    }
    const pointMatch = /^[-*•]\s+(.*)$/.exec(line);
    if (pointMatch && block.points.length < BOARD_LIMITS.points) {
      const text = cut(pointMatch[1], BOARD_LIMITS.pointChars);
      if (text) block.points.push(text);
    }
    // Autre ligne : ignorée (format non reconnu, sans erreur).
  }
  // Lignes de code vides en tête et en queue : retirées.
  while (block.code.length && !block.code[0].trim()) block.code.shift();
  while (block.code.length && !block.code[block.code.length - 1].trim()) block.code.pop();
  if (!block.title && block.points.length === 0 && block.code.length === 0) return null;
  return block;
}

/**
 * Analyseur en flux : sépare le texte parlé des blocs tableau, même coupés entre deux morceaux.
 * Un bloc non fermé avant maxBlockChars est abandonné ; à la fin du flux, un bloc ouvert est ignoré.
 */
export class BoardParser {
  private state: 'text' | 'board' = 'text';
  private pending = '';
  private body = '';

  write(chunk: string): BoardEvent[] {
    const events: BoardEvent[] = [];
    let input = this.pending + chunk;
    this.pending = '';

    while (input.length > 0) {
      if (this.state === 'text') {
        const idx = input.toLowerCase().indexOf(OPEN);
        if (idx >= 0) {
          if (idx > 0) events.push({ type: 'text', value: input.slice(0, idx) });
          this.state = 'board';
          this.body = '';
          input = input.slice(idx + OPEN.length);
          continue;
        }
        // Fin de morceau pouvant être le début de « [board] » : on garde ces caractères.
        const keep = partialSuffix(input, OPEN);
        const emit = input.slice(0, input.length - keep);
        if (emit) events.push({ type: 'text', value: emit });
        this.pending = input.slice(input.length - keep);
        input = '';
      } else {
        this.body += input;
        input = '';
        const idx = this.body.toLowerCase().indexOf(CLOSE);
        if (idx >= 0) {
          const block = parseBoardBody(this.body.slice(0, idx));
          this.state = 'text';
          const rest = this.body.slice(idx + CLOSE.length);
          this.body = '';
          if (block) events.push({ type: 'board', block });
          input = rest;
        } else if (this.body.length > BOARD_LIMITS.maxBlockChars) {
          // Bloc trop long : abandonné, on reprend le texte normal après (le contenu est perdu).
          this.state = 'text';
          this.body = '';
        }
      }
    }
    return events;
  }

  /** Fin du flux : le texte en attente est émis ; un bloc ouvert est ignoré. */
  flush(): BoardEvent[] {
    const events: BoardEvent[] = [];
    if (this.state === 'text' && this.pending) events.push({ type: 'text', value: this.pending });
    this.pending = '';
    this.body = '';
    this.state = 'text';
    return events;
  }
}

/** Longueur du plus long suffixe de `text` qui est un préfixe de `tag` (insensible à la casse). */
function partialSuffix(text: string, tag: string): number {
  const lower = text.toLowerCase();
  for (let k = Math.min(tag.length - 1, text.length); k > 0; k--) {
    if (tag.startsWith(lower.slice(lower.length - k))) return k;
  }
  return 0;
}
