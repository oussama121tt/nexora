// UI.1 — affichage de la maîtrise (lecture seule), partagé par Mon profil et le tableau de bord.
import type { MasteryProfile } from '../auth/accountApi.js';
import { masteryPercent } from '../auth/authText.js';
import { el } from './dom.js';

function bar(p: number, gap: boolean): HTMLElement {
  const fill = el('span');
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%`;
  return el('div', { class: gap ? 'bar gap' : 'bar', role: 'img', 'aria-label': `maîtrise ${masteryPercent(p)}` }, fill);
}

/** Lacunes puis compétences travaillées. Vide : message d'encouragement. */
export function masteryBlock(profile: MasteryProfile): HTMLElement {
  if (profile.gaps.length === 0 && profile.worked.length === 0) {
    return el('div', { class: 'nx-empty' },
      el('p', {}, 'Pas encore de réponses enregistrées.'),
      el('p', { class: 'muted nx-gap' }, 'Répondez à quelques exercices avec la tutrice : votre maîtrise apparaîtra ici.'));
  }
  const wrap = el('div');
  wrap.append(el('div', { class: 'nx-section-title' }, 'Lacunes'));
  if (profile.gaps.length === 0) {
    wrap.append(el('p', { class: 'muted' }, 'Aucune lacune marquée pour l’instant.'));
  }
  for (const g of profile.gaps) {
    wrap.append(el('div', { class: 'nx-item' },
      el('div', { class: 'nx-item-head' }, el('span', {}, g.name), el('span', { class: 'num' }, masteryPercent(g.p))),
      bar(g.p, true)));
  }
  wrap.append(el('div', { class: 'nx-section-title' }, 'Compétences travaillées'));
  if (profile.worked.length === 0) wrap.append(el('p', { class: 'muted' }, 'Aucune compétence travaillée pour l’instant.'));
  for (const w of profile.worked) {
    wrap.append(el('div', { class: 'nx-item' },
      el('div', { class: 'nx-item-head' }, el('span', {}, w.name), el('span', { class: 'num' }, masteryPercent(w.p))),
      bar(w.p, false)));
  }
  return wrap;
}
