// UI.1 — menu utilisateur discret de la page de la tutrice : une pastille dans l'en-tête existant.
// Ne change ni le canevas, ni la caméra, ni le cadrage. Sans compte : lien « Se connecter » (démo inchangée).
import { accountApi, type Me } from './accountApi.js';
import { roleLabel, type AccountRole } from './authText.js';
import { ADMIN_PATH, DASHBOARD_PATH, EVALUATIONS_PATH, EXERCISES_PATH, LOGIN_PATH, PROFILE_PATH, TEACHER_EVALUATIONS_PATH, TEACHER_EXERCISES_PATH, TEACHER_PATH, TUTRICE_PATH } from './routing.js';
import { el } from '../pages/dom.js';

function items(me: Me): HTMLElement[] {
  const role = me.role as AccountRole | null;
  const links: Array<[string, string]> = role === 'student' ? [['Tableau de bord', DASHBOARD_PATH], ['Exercices', EXERCISES_PATH], ['Évaluations', EVALUATIONS_PATH], ['Mon profil', PROFILE_PATH]] : [['Mon profil', PROFILE_PATH]];
  if (role === 'teacher' || role === 'admin') links.push(['Tableau de bord', TEACHER_PATH], ['Banque d’exercices', TEACHER_EXERCISES_PATH], ['Quiz', TEACHER_EVALUATIONS_PATH]);
  if (role === 'admin') links.push(['Administration', ADMIN_PATH]);
  const out: HTMLElement[] = links.map(([label, href]) => el('a', { href, class: 'nx-menu-item', role: 'menuitem' }, label));
  const logout = el('button', { type: 'button', class: 'nx-menu-item', role: 'menuitem', 'data-testid': 'tutrice-logout' }, 'Déconnexion');
  logout.addEventListener('click', () => {
    void accountApi.signOut().finally(() => { window.location.assign(TUTRICE_PATH); });
  });
  out.push(logout);
  return out;
}

/** Monte le menu dans l'en-tête de la tutrice (.app-header). Sans effet si l'en-tête est absent. */
export async function mountUserMenu(): Promise<void> {
  const header = document.querySelector<HTMLElement>('.app-header');
  if (!header) return;
  let me: Me | null = null;
  try {
    me = await accountApi.me();
  } catch {
    me = null;
  }
  const toggle = el('button', { type: 'button', class: 'nx-menu-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-testid': 'tutrice-menu-button' });
  const panel = el('div', { class: 'nx-menu-panel', role: 'menu', hidden: '' });
  const wrap = el('div', { class: 'nx-menu', 'data-testid': 'tutrice-menu' });
  if (!me) {
    const login = el('a', { href: LOGIN_PATH, class: 'nx-menu-btn', 'data-testid': 'tutrice-login' }, 'Se connecter');
    wrap.append(login);
  } else {
    toggle.append(`${me.name} · ${roleLabel(me.role)}`, el('span', { class: 'nx-caret', 'aria-hidden': 'true' }, '▾'));
    panel.append(...items(me));
    toggle.addEventListener('click', () => {
      const open = panel.hidden;
      panel.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', (ev) => {
      if (!wrap.contains(ev.target as Node)) { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); }
    });
    // UI.3 : Échap ferme le menu et rend le focus au bouton.
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !panel.hidden) { panel.hidden = true; toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
    });
    wrap.append(toggle, panel);
  }
  header.append(wrap);
}
