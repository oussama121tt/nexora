// UI.1 — barre du haut commune aux pages de compte : logo, liens selon le rôle, menu utilisateur.
import { accountApi, type Me } from '../auth/accountApi.js';
import { roleLabel, type AccountRole } from '../auth/authText.js';
import { ADMIN_PATH, CHALLENGES_PATH, DASHBOARD_PATH, EVALUATIONS_PATH, EXERCISES_PATH, LOGIN_PATH, PROFILE_PATH, TEACHER_EVALUATIONS_PATH, TEACHER_CHALLENGES_PATH, TEACHER_COURSES_PATH, TEACHER_EXERCISES_PATH, TEACHER_PATH, TUTRICE_PATH, PRACTICE_PATH, loginUrl } from '../auth/routing.js';
import { el, link } from './dom.js';

/** Logo NEXORA : mêmes tracés que la page de la tutrice (NE, X rouge, ORA, point rouge, tagline). */
export function wordmark(): HTMLElement {
  const wrap = el('a', { href: TUTRICE_PATH, class: 'wordmark', 'aria-label': 'NEXORA, retour à la tutrice' });
  wrap.innerHTML = `<svg viewBox="0 0 220 40" role="img" aria-label="NEXORA">
    <text x="0" y="30" font-family="Poppins, system-ui, sans-serif" font-size="30" font-weight="700" fill="#0A1D47">NE</text>
    <text x="52" y="30" font-family="Poppins, system-ui, sans-serif" font-size="30" font-weight="700" fill="#E31B23" stroke="#9F9F9E" stroke-width="0.6">X</text>
    <text x="76" y="30" font-family="Poppins, system-ui, sans-serif" font-size="30" font-weight="700" fill="#0A1D47">ORA</text>
    <circle cx="70" cy="6" r="3" fill="#E31B23"/>
  </svg>
  <span class="tagline">Learning <span class="beyond">Beyond</span> Limits</span>
  <span class="rule-red" aria-hidden="true"></span>`;
  return wrap;
}

/** Liens du haut selon le rôle (pages de compte). */
export function navLinks(role: AccountRole | null, current: string): HTMLElement[] {
  const items: Array<[string, string, boolean]> = role === 'student' ? [['Tableau de bord', DASHBOARD_PATH, true]] : [];
  items.push(['Tutrice', TUTRICE_PATH, true]);
  if (role === 'student') items.push(['Exercices', EXERCISES_PATH, true], ['Défis', CHALLENGES_PATH, true], ['Évaluations', EVALUATIONS_PATH, true], ['Entraînement', PRACTICE_PATH, true]);
  if (role) items.push(['Mon profil', PROFILE_PATH, true]);
  if (role === 'teacher' || role === 'admin') items.push(['Tableau de bord', TEACHER_PATH, true]);
  if (role === 'teacher' || role === 'admin') items.push(['Banque d’exercices', TEACHER_EXERCISES_PATH, true], ['Défis', TEACHER_CHALLENGES_PATH, true], ['Quiz', TEACHER_EVALUATIONS_PATH, true], ['Cours', TEACHER_COURSES_PATH, true]);
  if (role === 'admin') items.push(['Administration', ADMIN_PATH, true]);
  return items.map(([label, href]) =>
    link(href, label, current === href ? 'btn btn-ghost nx-nav-current' : 'btn btn-ghost') as HTMLElement);
}

/** Menu utilisateur : nom, rôle, Mon profil, Déconnexion (ou « Se connecter » sans compte). */
export function userMenu(me: Me | null, onSignedOut: () => void): HTMLElement {
  if (!me) {
    return link(loginUrl(window.location.pathname === LOGIN_PATH ? TUTRICE_PATH : window.location.pathname), 'Se connecter', 'btn btn-primary btn-small');
  }
  const signOut = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'account-logout' }, 'Déconnexion');
  signOut.addEventListener('click', () => {
    signOut.disabled = true;
    void accountApi.signOut().finally(onSignedOut);
  });
  return el('div', { class: 'nx-user', 'data-testid': 'account-user' },
    el('span', { class: 'nx-user-name' }, me.name),
    el('span', { class: 'badge' }, roleLabel(me.role)),
    signOut);
}

/** Construit la barre du haut dans le conteneur fourni. */
export function renderTopBar(container: HTMLElement, me: Me | null, current: string, onSignedOut: () => void): void {
  const nav = el('nav', { class: 'nx-nav', 'aria-label': 'Navigation' }, ...navLinks((me?.role as AccountRole) ?? null, current));
  container.replaceChildren(
    el('header', { class: 'nx-topbar' },
      wordmark(),
      nav,
      userMenu(me, onSignedOut)),
  );
}
