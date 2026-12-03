// NIVEAU — carte « Mon niveau d'étude » du tableau de bord étudiant : année du cycle ingénieur + semestre.
// Le serveur fait les inscriptions ; la carte n'affiche que ce qu'il renvoie.
import { AccountApiError } from '../auth/accountApi.js';
import { levelApi, type CurrentLevel, type LevelOption } from '../level/api.js';
import { SEMESTER_LABELS, YEAR_LABELS, chooseSummary, findLevel, subjectsPreview } from '../level/text.js';
import { el } from './dom.js';

/** onChanged : appelé après un enregistrement réussi (SYNC.4 : le tableau de bord relit ses matières). */
export function levelCard(onChanged?: () => void): HTMLElement {
  const card = el('section', { class: 'nx-card', 'data-testid': 'level-card' }, el('p', { class: 'nx-loading' }, 'Chargement de votre niveau…'));

  const form = (options: LevelOption[], current: CurrentLevel | null) => {
    const year = el('select', { class: 'input', id: 'lvl-year', 'data-testid': 'level-year' }) as HTMLSelectElement;
    for (const y of [1, 2, 3]) year.append(el('option', { value: String(y) }, YEAR_LABELS[y]));
    const sem = el('select', { class: 'input', id: 'lvl-sem', 'data-testid': 'level-semester' }) as HTMLSelectElement;
    for (const s of ['S1', 'S2'] as const) sem.append(el('option', { value: s }, SEMESTER_LABELS[s]));
    if (current) { year.value = String(current.year); sem.value = current.semester; }
    const preview = el('p', { class: 'muted', 'data-testid': 'level-preview' });
    const errorBox = el('div', { class: 'alert', role: 'alert', hidden: '' });
    const save = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'level-save' }, current ? 'Changer de niveau' : 'Enregistrer mon niveau') as HTMLButtonElement;
    const selected = () => findLevel(options, Number(year.value), sem.value as 'S1' | 'S2');
    const refresh = () => {
      const o = selected();
      preview.textContent = subjectsPreview(o);
      save.disabled = !o || (current?.id === o.id);
    };
    year.addEventListener('change', refresh);
    sem.addEventListener('change', refresh);
    refresh();
    save.addEventListener('click', async () => {
      const o = selected();
      if (!o) return;
      save.disabled = true;
      errorBox.hidden = true;
      try {
        const r = await levelApi.choose(o.id);
        const reload = el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-testid': 'level-reload' }, 'Voir mon tableau de bord à jour');
        reload.addEventListener('click', () => location.reload());
        card.replaceChildren(
          el('h2', { style: 'margin-top: 0' }, 'Mon niveau d’étude'),
          el('div', { class: 'alert alert-ok', role: 'status', 'data-testid': 'level-result' }, ...chooseSummary(r).map((l) => el('p', { style: 'margin: 2px 0' }, l))),
          reload);
        onChanged?.();
      } catch (err) {
        errorBox.textContent = err instanceof AccountApiError ? err.message : 'Enregistrement impossible.';
        errorBox.hidden = false;
        save.disabled = false;
      }
    });
    return el('div', { class: 'nx-gap' },
      el('div', { class: 'nx-row nx-gap', style: 'flex-wrap: wrap' },
        el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'lvl-year' }, 'Année'), year),
        el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'lvl-sem' }, 'Semestre'), sem),
        el('div', { style: 'align-self: flex-end' }, save)),
      preview,
      ...(current ? [el('p', { class: 'muted' }, 'En changeant, vous quittez les matières de votre ancien niveau. Vos réponses, résultats et points sont conservés ; les inscriptions faites par l’administration restent.')] : []),
      errorBox);
  };

  void levelApi.get().then(({ current, options }) => {
    if (!current) {
      card.replaceChildren(
        el('h2', { style: 'margin-top: 0' }, 'Choisissez votre niveau d’étude'),
        el('p', {}, 'Indiquez votre année et votre semestre : vous serez inscrit automatiquement aux matières correspondantes.'),
        form(options, null));
      return;
    }
    const change = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'level-change' }, 'Changer');
    const zone = el('div', {});
    change.addEventListener('click', () => { change.hidden = true; zone.replaceChildren(form(options, current)); });
    card.replaceChildren(
      el('div', { class: 'nx-row nx-gap', style: 'justify-content: space-between; align-items: center' },
        el('p', { style: 'margin: 0', 'data-testid': 'level-current' }, 'Niveau : ', el('strong', {}, current.name)),
        change),
      zone);
  }).catch((err) => {
    card.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Niveau indisponible.'));
  });
  return card;
}
