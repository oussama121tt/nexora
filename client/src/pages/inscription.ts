// UI.1 — page d'inscription (/inscription) : étudiant, ou professeur avec code d'invitation.
import './entry.js';
import { accountApi, AccountApiError } from '../auth/accountApi.js';
import { emailProblem, passwordProblem, registerFailureView, type AccountRole } from '../auth/authText.js';
import { afterLoginTarget, LOGIN_PATH, REGISTER_PATH, safeNext } from '../auth/routing.js';
import { el, $ } from './dom.js';
import { classroomFigure, wordmark } from './shell.js';

type Choice = 'student' | 'teacher';

function visual(): HTMLElement {
  return el('section', { class: 'nx-visual', 'aria-label': 'NEXORA' },
    wordmark(),
    el('h2', {}, 'Rejoignez ', el('strong', {}, 'NEXORA'), '.'),
    el('p', {}, 'Les étudiants créent leur compte librement. Les professeurs s’inscrivent avec le code d’invitation fourni par l’administration.'),
    el('ul', { class: 'nx-points' },
      el('li', {}, 'Inscription gratuite pour les étudiants'),
      el('li', {}, 'Code d’invitation à usage limité pour les professeurs'),
      el('li', {}, 'Vos données restent pseudonymes côté apprentissage')),
    classroomFigure());
}

/** Erreur de champ : annoncée (role=alert) seulement à son apparition. */
function showErr(box: HTMLElement, message: string): void {
  box.textContent = message;
  box.setAttribute('role', 'alert');
}

function renderRegister(next: string | null): void {
  const app = $('app');
  let choice: Choice = 'student';

  const radio = (value: Choice, label: string) => {
    const input = el('input', { type: 'radio', name: 'role', value, 'data-testid': `role-${value}` }) as HTMLInputElement;
    input.checked = value === choice;
    return el('label', {}, input, el('span', {}, label));
  };
  const studentRadio = radio('student', 'Étudiant');
  const teacherRadio = radio('teacher', 'Professeur');
  const segment = el('div', { class: 'nx-segment', role: 'radiogroup', 'aria-label': 'Type de compte' }, studentRadio, teacherRadio);

  const name = el('input', { id: 'name', name: 'name', type: 'text', class: 'input', autocomplete: 'name', maxlength: '100', required: '' });
  const email = el('input', { id: 'email', name: 'email', type: 'email', class: 'input', autocomplete: 'email', maxlength: '254', required: '' });
  const password = el('input', { id: 'password', name: 'password', type: 'password', class: 'input', autocomplete: 'new-password', required: '', 'aria-describedby': 'hint-password' });
  const code = el('input', { id: 'code', name: 'teacherCode', type: 'text', class: 'input', autocomplete: 'off', 'aria-describedby': 'hint-code' });
  const toggle = el('button', { type: 'button', class: 'toggle-pw', 'aria-pressed': 'false' }, 'Afficher');
  toggle.addEventListener('click', () => {
    const shown = password.getAttribute('type') === 'text';
    password.setAttribute('type', shown ? 'password' : 'text');
    toggle.setAttribute('aria-pressed', String(!shown));
    toggle.textContent = shown ? 'Afficher' : 'Masquer';
  });

  const errName = el('div', { class: 'field-error', id: 'err-name' });
  const errEmail = el('div', { class: 'field-error', id: 'err-email' });
  const errPassword = el('div', { class: 'field-error', id: 'err-password' });
  const errCode = el('div', { class: 'field-error', id: 'err-code' });
  const alertBox = el('div', { class: 'alert', role: 'alert', hidden: '', 'data-testid': 'register-error' });
  const codeField = el('div', { class: 'field', 'data-testid': 'code-field' },
    el('label', { for: 'code' }, 'Code d’invitation'),
    code,
    el('span', { class: 'hint', id: 'hint-code' }, 'Code fourni par l’administration. Il ne peut être utilisé qu’un nombre limité de fois.'),
    errCode);
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', 'data-testid': 'register-submit' }, 'Créer mon compte');
  // FIX.1b : compte créé mais connexion automatique refusée → avis et lien vers la connexion (formulaire retiré).
  const noticeBox = el('div', { class: 'alert', role: 'status', hidden: '', 'data-testid': 'register-notice' });
  const loginLink = el('a', { href: LOGIN_PATH, 'data-testid': 'register-login-link', class: 'btn btn-primary' }, 'Se connecter');
  const noticeRow = el('div', { class: 'nx-row', style: 'margin-top: 6px', hidden: '', 'data-testid': 'register-notice-action' }, loginLink);
  let accountCreated = false;

  const updateChoice = () => {
    choice = teacherRadio.querySelector('input')!.checked ? 'teacher' : 'student';
    codeField.style.display = choice === 'teacher' ? '' : 'none';
    submit.textContent = choice === 'teacher' ? 'Créer mon compte professeur' : 'Créer mon compte';
    alertBox.hidden = true;
  };
  studentRadio.querySelector('input')!.addEventListener('change', updateChoice);
  teacherRadio.querySelector('input')!.addEventListener('change', updateChoice);

  const form = el('form', { novalidate: '', 'data-testid': 'register-form' },
    segment,
    el('div', { class: 'field' }, el('label', { for: 'name' }, 'Nom affiché'), name, errName),
    el('div', { class: 'field' }, el('label', { for: 'email' }, 'Adresse e-mail'), email, errEmail),
    el('div', { class: 'field' }, el('label', { for: 'password' }, 'Mot de passe'),
      el('div', { class: 'input-row-pw' }, password, toggle),
      el('span', { class: 'hint', id: 'hint-password' }, '8 caractères minimum.'),
      errPassword),
    codeField,
    alertBox,
    noticeBox,
    noticeRow,
    el('div', { class: 'nx-row', style: 'margin-top: 6px' }, submit));

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (accountCreated) return; // compte déjà créé : jamais de seconde création
    for (const e of [errName, errEmail, errPassword, errCode]) { e.textContent = ''; e.removeAttribute('role'); }
    alertBox.hidden = true;
    const who = name.value.trim();
    const mail = email.value.trim().toLowerCase();
    const pw = password.value;
    const teacherCode = code.value.trim();
    let ok = true;
    if (who.length === 0 || who.length > 100) { showErr(errName, 'Indiquez votre nom (100 caractères maximum).'); ok = false; }
    const mp = emailProblem(mail);
    if (mp) { showErr(errEmail, mp); ok = false; }
    const pp = passwordProblem(pw);
    if (pp) { showErr(errPassword, pp); ok = false; }
    if (choice === 'teacher' && teacherCode.length === 0) {
      showErr(errCode, 'Le code d’invitation est requis pour un compte professeur.');
      ok = false;
    }
    if (!ok) return;
    submit.disabled = true;
    submit.textContent = 'Création du compte…';
    void (async () => {
      try {
        await accountApi.signUp({ name: who, email: mail, password: pw, ...(choice === 'teacher' ? { teacherCode } : {}) });
        accountCreated = true;
        await accountApi.signIn(mail, pw);
        const me = await accountApi.me();
        // Ne redirige que si l'utilisateur est toujours sur la page d'inscription.
        if (window.location.pathname !== REGISTER_PATH) return;
        window.location.assign(afterLoginTarget((me?.role ?? null) as AccountRole | null, next));
      } catch (err) {
        const message = err instanceof AccountApiError ? err.message : 'Inscription impossible. Réessayez.';
        if (accountCreated) {
          // Le compte existe : on n'affiche plus le formulaire, pour ne pas le recréer.
          const view = registerFailureView(true, message);
          alertBox.textContent = view.message;
          alertBox.hidden = false;
          noticeBox.textContent = view.notice ?? '';
          noticeBox.hidden = false;
          noticeRow.hidden = false;
          submit.hidden = true;
          for (const field of [name, email, password, code]) field.disabled = true;
          return;
        }
        if (err instanceof AccountApiError && err.code === 'INVITE_INVALID') {
          showErr(errCode, message);
        } else if (err instanceof AccountApiError && err.code === 'EMAIL_TAKEN') {
          showErr(errEmail, message);
        } else {
          alertBox.textContent = message;
          alertBox.hidden = false;
        }
        submit.disabled = false;
        submit.textContent = choice === 'teacher' ? 'Créer mon compte professeur' : 'Créer mon compte';
      }
    })();
  });

  updateChoice();
  const loginHref = next ? `${LOGIN_PATH}?next=${encodeURIComponent(next)}` : LOGIN_PATH;
  const card = el('section', { class: 'nx-auth-card' },
    el('div', { class: 'nx-auth-inner' },
      el('p', { class: 'eyebrow' }, 'Nouveau compte'),
      el('h1', {}, 'Inscription'),
      el('p', { class: 'sub' }, 'Choisissez votre profil, puis renseignez vos informations.'),
      form,
      el('p', { class: 'nx-auth-foot' }, 'Déjà inscrit ? ', el('a', { href: loginHref, 'data-testid': 'go-login' }, 'Se connecter'))));

  app.replaceChildren(el('div', { class: 'nx-auth' }, visual(), card));
  name.focus();
}

async function start(): Promise<void> {
  const next = safeNext(new URLSearchParams(window.location.search).get('next'));
  // Déjà connecté : pas besoin de s'inscrire à nouveau.
  try {
    const me = await accountApi.me();
    if (me) {
      if (window.location.pathname === REGISTER_PATH) window.location.replace(afterLoginTarget(me.role as AccountRole, next));
      return;
    }
  } catch {
    // serveur injoignable : formulaire affiché
  }
  renderRegister(next);
}

void start();
