// UI.1 — page de connexion (/connexion). Mise en page pleine hauteur : marque NEXORA à gauche, formulaire à droite.
import './entry.js';
import { accountApi, AccountApiError } from '../auth/accountApi.js';
import { emailProblem, passwordProblem, type AccountRole } from '../auth/authText.js';
import { afterLoginTarget, LOGIN_PATH, REGISTER_PATH, TUTRICE_PATH } from '../auth/routing.js';
import { el, $ } from './dom.js';
import { classroomFigure, wordmark } from './shell.js';

function visual(): HTMLElement {
  return el('section', { class: 'nx-visual', 'aria-label': 'NEXORA' },
    wordmark(),
    el('h2', {}, 'Apprendre avec une tutrice ', el('strong', {}, 'qui vous écoute'), '.'),
    el('p', {}, 'NEXORA adapte chaque exercice à votre niveau et suit votre progression compétence par compétence.'),
    el('ul', { class: 'nx-points' },
      el('li', {}, 'Exercices adaptés à vos lacunes'),
      el('li', {}, 'Un profil de maîtrise clair et lisible'),
      el('li', {}, 'Un espace pour les professeurs et l’administration')),
    classroomFigure());
}

function fieldBlock(id: string, label: string, input: HTMLElement, error: HTMLElement): HTMLElement {
  return el('div', { class: 'field' }, el('label', { for: id }, label), input, error);
}

function renderLogin(next: string | null): void {
  const app = $('app');
  const email = el('input', { id: 'email', name: 'email', type: 'email', class: 'input', autocomplete: 'email', required: '', 'aria-describedby': 'err-email' });
  const password = el('input', { id: 'password', name: 'password', type: 'password', class: 'input', autocomplete: 'current-password', required: '', 'aria-describedby': 'err-password' });
  const toggle = el('button', { type: 'button', class: 'toggle-pw', 'aria-pressed': 'false', 'aria-controls': 'password' }, 'Afficher');
  toggle.addEventListener('click', () => {
    const shown = password.getAttribute('type') === 'text';
    password.setAttribute('type', shown ? 'password' : 'text');
    toggle.setAttribute('aria-pressed', String(!shown));
    toggle.textContent = shown ? 'Afficher' : 'Masquer';
  });
  // Erreurs annoncées (role=alert) seulement au moment où elles apparaissent.
  const errEmail = el('div', { class: 'field-error', id: 'err-email' });
  const errPassword = el('div', { class: 'field-error', id: 'err-password' });
  const alertBox = el('div', { class: 'alert', role: 'alert', hidden: '', 'data-testid': 'login-error' });
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', 'data-testid': 'login-submit' }, 'Se connecter');
  const passwordWrap = el('div', { class: 'input-row-pw' }, password, toggle);

  const form = el('form', { novalidate: '', 'data-testid': 'login-form' },
    fieldBlock('email', 'Adresse e-mail', email, errEmail),
    el('div', { class: 'field' }, el('label', { for: 'password' }, 'Mot de passe'), passwordWrap, errPassword),
    alertBox,
    el('div', { class: 'nx-row', style: 'margin-top: 6px' }, submit));

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    errEmail.textContent = '';
    errPassword.textContent = '';
    errEmail.removeAttribute('role');
    errPassword.removeAttribute('role');
    alertBox.hidden = true;
    email.removeAttribute('aria-invalid');
    password.removeAttribute('aria-invalid');
    const mail = email.value.trim().toLowerCase();
    const pw = password.value;
    const pbProblem = passwordProblem(pw);
    const mailProblem = emailProblem(mail);
    if (mailProblem) { errEmail.textContent = mailProblem; errEmail.setAttribute('role', 'alert'); email.setAttribute('aria-invalid', 'true'); }
    if (pbProblem && !mailProblem) { errPassword.textContent = pbProblem; errPassword.setAttribute('role', 'alert'); password.setAttribute('aria-invalid', 'true'); }
    if (mailProblem || pbProblem) return;
    submit.disabled = true;
    submit.textContent = 'Connexion…';
    void (async () => {
      try {
        await accountApi.signIn(mail, pw);
        const me = await accountApi.me();
        if (!me) throw new Error('session absente');
        // Ne redirige que si l'utilisateur est toujours sur la page de connexion : une navigation faite entre-temps gagne.
        if (window.location.pathname !== LOGIN_PATH) return;
        window.location.assign(afterLoginTarget(me.role as AccountRole | null, next));
      } catch (err) {
        alertBox.textContent = err instanceof AccountApiError ? err.message : 'Connexion impossible. Réessayez.';
        alertBox.hidden = false;
        password.value = '';
        password.focus();
      } finally {
        submit.disabled = false;
        submit.textContent = 'Se connecter';
      }
    })();
  });

  const registerHref = next ? `${REGISTER_PATH}?next=${encodeURIComponent(next)}` : REGISTER_PATH;
  // Lien secondaire, affiché seulement si le serveur annonce le mode démo (jamais en production).
  const demoP = el('p', { class: 'nx-auth-foot nx-demo-foot', hidden: '' },
    el('a', { href: TUTRICE_PATH, 'data-testid': 'continue-demo' }, 'Continuer sans compte'));
  const card = el('section', { class: 'nx-auth-card' },
    el('div', { class: 'nx-auth-inner' },
      el('p', { class: 'eyebrow' }, 'Espace NEXORA'),
      el('h1', {}, 'Connexion'),
      el('p', { class: 'sub' }, 'Accédez à votre espace avec votre adresse e-mail.'),
      form,
      el('p', { class: 'nx-auth-foot' }, 'Pas encore de compte ? ', el('a', { href: registerHref, 'data-testid': 'go-register' }, 'Créer un compte')),
      demoP));

  app.replaceChildren(el('div', { class: 'nx-auth' }, visual(), card));
  email.focus();
  void accountApi.mode().then((m) => { demoP.hidden = !m.demo; });
}

async function start(): Promise<void> {
  const next = new URLSearchParams(window.location.search).get('next');
  try {
    const me = await accountApi.me();
    if (me) {
      // Redirection seulement si la page est encore /connexion (la réponse peut arriver après une autre navigation).
      if (window.location.pathname === LOGIN_PATH) {
        window.location.replace(afterLoginTarget(me.role as AccountRole | null, next));
      }
      return;
    }
  } catch {
    // serveur injoignable : on affiche le formulaire quand même
  }
  renderLogin(next);
}

void start();
