// AGENTS — bouton « Comprendre mon erreur » (agent d'évaluation), sous une réponse incorrecte d'exercice ou de défi.
import { AccountApiError } from '../auth/accountApi.js';
import { el } from '../pages/dom.js';
import { explainApi, type Explanation } from './api.js';

/** Origine de l'explication, dite clairement (IA ou règles), avec ce que le LLM a reçu. */
export function explanationSourceText(e: Explanation): string {
  return e.source === 'ia'
    ? `Explication rédigée par l’IA (${e.model ?? 'modèle local'}) à partir de ce que vous voyez déjà ; elle ne change pas la correction du serveur.`
    : 'Explication fondée sur des règles (sans IA).';
}

export function explainButton(submissionId: string): HTMLElement {
  const box = el('div', { class: 'nx-gap', 'data-testid': 'explain-box' });
  const btn = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'explain-error' }, 'Comprendre mon erreur') as HTMLButtonElement;
  btn.addEventListener('click', () => {
    btn.disabled = true;
    box.replaceChildren(el('p', { class: 'nx-loading' }, 'Analyse de votre réponse… (avec l’IA locale, jusqu’à une trentaine de secondes)'));
    explainApi.explain(submissionId)
      .then((e) => {
        btn.hidden = true;
        box.replaceChildren(el('div', { class: 'nx-card-inner', 'data-testid': 'explanation' },
          el('p', { style: 'margin-top: 0' }, e.text),
          ...(e.notice ? [el('p', { class: 'muted nx-exo-meta' }, e.notice)] : []),
          el('p', { class: 'muted nx-exo-meta', 'data-testid': 'explanation-source' }, explanationSourceText(e))));
      })
      .catch((err) => {
        btn.disabled = false;
        box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Explication indisponible.'));
      });
  });
  return el('div', {}, btn, box);
}
