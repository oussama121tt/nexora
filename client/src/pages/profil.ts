// UI.1 — Mon profil (/profil) : identité et maîtrise, lecture seule. Accessible à tout compte connecté.
import './entry.js';
import { accountApi, AccountApiError, type Me } from '../auth/accountApi.js';
import { passwordProblem, roleLabel } from '../auth/authText.js';
import { PROFILE_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { masteryBlock } from './mastery.js';

function identityCard(me: Me): HTMLElement {
  return el('section', { class: 'nx-card', 'data-testid': 'profile-identity' },
    el('h2', {}, 'Identité'),
    el('div', { class: 'nx-grid-2' },
      el('div', {}, el('p', { class: 'muted' }, 'Nom'), el('p', { 'data-testid': 'profile-name' }, me.name)),
      el('div', {}, el('p', { class: 'muted' }, 'Adresse e-mail'), el('p', {}, me.email))),
    el('div', { class: 'nx-row nx-gap' }, el('span', { class: 'badge badge-navy' }, roleLabel(me.role))));
}

async function loadMastery(box: HTMLElement): Promise<void> {
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement de votre maîtrise…'));
  try {
    const profile = await accountApi.profile();
    box.replaceChildren(masteryBlock(profile));
  } catch (err) {
    const message = err instanceof AccountApiError ? err.message : 'Profil indisponible pour le moment.';
    const retry = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'profile-retry' }, 'Réessayer');
    retry.addEventListener('click', () => void loadMastery(box));
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, message), el('div', { class: 'nx-row nx-gap' }, retry));
  }
}

/** Sécurité : changement de mot de passe (actuel, nouveau, confirmation) et déconnexion des autres sessions. */
function securityCard(): HTMLElement {
  const current = el('input', { id: 'pw-current', name: 'currentPassword', type: 'password', class: 'input', autocomplete: 'current-password', required: '' }) as HTMLInputElement;
  const next = el('input', { id: 'pw-new', name: 'newPassword', type: 'password', class: 'input', autocomplete: 'new-password', required: '', 'aria-describedby': 'pw-new-hint' }) as HTMLInputElement;
  const confirm = el('input', { id: 'pw-confirm', name: 'confirmPassword', type: 'password', class: 'input', autocomplete: 'new-password', required: '' }) as HTMLInputElement;
  const others = el('input', { id: 'pw-others', type: 'checkbox' }) as HTMLInputElement;
  const errBox = el('div', { class: 'alert', role: 'alert', hidden: '', 'data-testid': 'password-error' });
  const okBox = el('div', { class: 'alert alert-ok', role: 'status', hidden: '', 'data-testid': 'password-ok' });
  const submit = el('button', { type: 'submit', class: 'btn btn-primary', 'data-testid': 'password-submit' }, 'Changer le mot de passe');
  const fail = (msg: string) => { okBox.hidden = true; errBox.textContent = msg; errBox.hidden = false; };
  const form = el('form', { novalidate: '', 'data-testid': 'password-form' },
    el('div', { class: 'field' }, el('label', { for: 'pw-current' }, 'Mot de passe actuel'), current),
    el('div', { class: 'field' }, el('label', { for: 'pw-new' }, 'Nouveau mot de passe'), next,
      el('span', { class: 'hint', id: 'pw-new-hint' }, '8 caractères minimum.')),
    el('div', { class: 'field' }, el('label', { for: 'pw-confirm' }, 'Confirmer le nouveau mot de passe'), confirm),
    el('label', { class: 'nx-check', for: 'pw-others' }, others, ' Déconnecter mes autres sessions'),
    errBox, okBox,
    el('div', { class: 'nx-row nx-gap' }, submit));

  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    errBox.hidden = true;
    okBox.hidden = true;
    if (!current.value) return fail('Indiquez votre mot de passe actuel.');
    const problem = passwordProblem(next.value);
    if (problem) return fail(problem);
    if (next.value !== confirm.value) return fail('Les deux mots de passe ne correspondent pas.');
    if (next.value === current.value) return fail('Le nouveau mot de passe doit être différent de l’actuel.');
    submit.disabled = true;
    accountApi.changePassword(current.value, next.value, others.checked)
      .then(() => { form.reset(); okBox.textContent = 'Mot de passe modifié.'; okBox.hidden = false; })
      .catch((err) => fail(err instanceof AccountApiError ? err.message : 'Modification impossible. Réessayez.'))
      .finally(() => { submit.disabled = false; });
  });

  return el('section', { class: 'nx-card', 'data-testid': 'security-card' },
    el('h2', {}, 'Sécurité'),
    el('p', { class: 'muted' }, 'Changez votre mot de passe. Cochez la case pour fermer vos sessions ouvertes ailleurs.'),
    form);
}

async function start(): Promise<void> {
  const g = await gate(PROFILE_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(PROFILE_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(PROFILE_PATH, me);
  const mastery = el('section', { class: 'nx-card', 'data-testid': 'profile-mastery' }, el('h2', {}, 'Ma maîtrise'));
  const box = el('div');
  mastery.append(box);
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Votre espace'), el('h1', { class: 'page-title' }, 'Mon profil'))),
    identityCard(me),
    ...(me.role === 'student' ? [mastery] : []),
    securityCard());
  // « Ma maîtrise » concerne les étudiants seulement.
  if (me.role === 'student') void loadMastery(box);
}

void start();
