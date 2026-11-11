// UI.1 — garde des pages protégées et cadre commun (barre du haut + contenu).
import { accountApi, type Me } from '../auth/accountApi.js';
import { roleLabel, type AccountRole } from '../auth/authText.js';
import { guardFor, homeFor, loginUrl } from '../auth/routing.js';
import { el, $, link } from './dom.js';
import { renderTopBar } from './shell.js';

export type Gate =
  | { state: 'redirecting' }
  | { state: 'forbidden'; me: Me }
  | { state: 'ok'; me: Me | null };

/** Décide si la page s'affiche : connexion (avec retour), accès refusé, ou page. */
export async function gate(path: string): Promise<Gate> {
  let me: Me | null = null;
  try {
    me = await accountApi.me();
  } catch {
    me = null;
  }
  const decision = guardFor(path, (me?.role as AccountRole | undefined) ?? null);
  if (decision.kind === 'login') {
    window.location.replace(loginUrl(decision.next));
    return { state: 'redirecting' };
  }
  if (decision.kind === 'forbidden' && me) return { state: 'forbidden', me };
  return { state: 'ok', me };
}

/** Monte la barre du haut et la zone de contenu dans #app. Renvoie la zone de contenu. */
export function mountFrame(current: string, me: Me | null): HTMLElement {
  const app = $('app');
  const top = el('div', { id: 'nx-top' });
  const main = el('main', { class: 'nx-main', id: 'nx-main' });
  app.replaceChildren(top, main);
  renderTopBar(top, me, current, () => { window.location.assign('/connexion'); });
  return main;
}

/** Page « Accès refusé » : message clair et retour vers l'espace du rôle. */
export function renderForbidden(current: string, me: Me): void {
  const main = mountFrame(current, me);
  main.append(el('section', { class: 'nx-card nx-narrow', 'data-testid': 'forbidden' },
    el('p', { class: 'eyebrow' }, 'Accès refusé'),
    el('h1', { class: 'page-title' }, 'Cette page n’est pas accessible à votre rôle'),
    el('p', { class: 'muted nx-gap' }, `Vous êtes connecté en tant que ${roleLabel(me.role)}.`),
    el('div', { class: 'nx-row nx-gap' },
      link(homeFor(me.role as AccountRole), 'Retour à mon espace', 'btn btn-primary'))));
}
