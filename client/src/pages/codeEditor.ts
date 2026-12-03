// EX.4 — éditeur de code Python minimal (zone de texte à police fixe ; Tab insère 4 espaces).
import { el } from './dom.js';
import { codeFailureLines, insertIndent } from '../learning/text.js';
import type { Feedback } from '../learning/api.js';

export function codeEditor(id: string, starter: string, label: string): { root: HTMLElement; area: HTMLTextAreaElement } {
  const area = el('textarea', { id, class: 'input nx-mono nx-code-editor', rows: String(Math.max(8, starter.split('\n').length + 4)), spellcheck: 'false', autocapitalize: 'off', 'data-testid': 'code-editor' }) as HTMLTextAreaElement;
  area.value = starter;
  area.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    const r = insertIndent(area.value, area.selectionStart, area.selectionEnd);
    area.value = r.value;
    area.selectionStart = area.selectionEnd = r.cursor;
  });
  const root = el('div', { class: 'field' }, el('label', { for: id }, label), area,
    el('span', { class: 'hint' }, 'Votre code est exécuté sur le serveur, dans un environnement isolé, contre des tests cachés. Tab insère 4 espaces ; Échap puis Tab pour quitter la zone.'));
  area.addEventListener('keydown', (e) => { if (e.key === 'Escape') area.blur(); });
  return { root, area };
}

/** Détail d'une correction de code : premier test échoué et sortie de print(). */
export function codeFeedbackView(f: Feedback): HTMLElement | null {
  if (f.kind !== 'code') return null;
  const lines = codeFailureLines(f);
  if (!lines.length && !f.output) return null;
  return el('div', { class: 'nx-card-inner', 'data-testid': 'code-feedback' },
    ...(lines.length ? [el('pre', { class: 'nx-code' }, lines.join('\n'))] : []),
    ...(f.output ? [el('p', { class: 'muted' }, 'Affichage de votre programme (print) :'), el('pre', { class: 'nx-code' }, f.output)] : []));
}
