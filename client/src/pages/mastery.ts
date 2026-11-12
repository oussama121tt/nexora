// UI.1 — affichage de la maîtrise (lecture seule), partagé par Mon profil et le tableau de bord.
// KT.5 : compétences travaillées regroupées par compétence parente ; « À découvrir » (non évaluées) replié.
import type { MasteryItem, MasteryProfile, WorkedItem } from '../auth/accountApi.js';
import { masteryPercent } from '../auth/authText.js';
import { el } from './dom.js';

const NO_PARENT = 'Autres compétences';

function bar(p: number, gap: boolean): HTMLElement {
  const fill = el('span');
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%`;
  return el('div', { class: gap ? 'bar gap' : 'bar', role: 'img', 'aria-label': `maîtrise ${masteryPercent(p)}` }, fill);
}

/** Regroupe les éléments par nom de compétence parente, dans l'ordre d'apparition. */
export function groupByParent<T extends { parentName?: string | null }>(items: T[]): Array<{ title: string; items: T[] }> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const title = item.parentName ?? NO_PARENT;
    const list = groups.get(title) ?? [];
    list.push(item);
    groups.set(title, list);
  }
  return [...groups.entries()].map(([title, list]) => ({ title, items: list }));
}

function workedItem(w: WorkedItem): HTMLElement {
  return el('div', { class: 'nx-item', 'data-testid': 'worked-item' },
    el('div', { class: 'nx-item-head' }, el('span', {}, w.name), el('span', { class: 'num' }, masteryPercent(w.p))),
    bar(w.p, false));
}

/** Lacunes, puis compétences travaillées (par parent), puis « À découvrir » replié. */
export function masteryBlock(profile: MasteryProfile): HTMLElement {
  const unassessed = profile.unassessed ?? [];
  if (profile.gaps.length === 0 && profile.worked.length === 0 && unassessed.length === 0) {
    return el('div', { class: 'nx-empty' },
      el('p', {}, 'Pas encore de réponses enregistrées.'),
      el('p', { class: 'muted nx-gap' }, 'Répondez à quelques exercices avec la tutrice : votre maîtrise apparaîtra ici.'));
  }
  const wrap = el('div');
  wrap.append(el('div', { class: 'nx-section-title' }, 'Lacunes'));
  if (profile.gaps.length === 0) {
    wrap.append(el('p', { class: 'muted' }, 'Aucune lacune marquée pour l’instant.'));
  }
  for (const g of profile.gaps as MasteryItem[]) {
    wrap.append(el('div', { class: 'nx-item' },
      el('div', { class: 'nx-item-head' }, el('span', {}, g.name), el('span', { class: 'num' }, masteryPercent(g.p))),
      bar(g.p, true)));
  }

  wrap.append(el('div', { class: 'nx-section-title' }, 'Compétences travaillées'));
  if (profile.worked.length === 0) {
    wrap.append(el('p', { class: 'muted' }, 'Aucune compétence travaillée pour l’instant.'));
  }
  for (const group of groupByParent(profile.worked)) {
    wrap.append(el('h3', { class: 'nx-group-title' }, group.title));
    for (const w of group.items) wrap.append(workedItem(w));
  }

  if (unassessed.length > 0) {
    const details = el('details', { class: 'nx-unassessed', 'data-testid': 'unassessed' },
      el('summary', {}, `À découvrir (${unassessed.length})`));
    for (const group of groupByParent(unassessed)) {
      details.append(el('h3', { class: 'nx-group-title' }, group.title));
      for (const u of group.items) details.append(el('p', { class: 'muted', 'data-testid': 'unassessed-item' }, u.name));
    }
    wrap.append(details);
  }
  return wrap;
}
