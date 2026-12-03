// UI.1 — Mon profil (/profil) : identité (nom modifiable ; rôle et e-mail en lecture seule), matières, maîtrise,
// mot de passe. Accessible à tout compte connecté.
import './entry.js';
import { accountApi, AccountApiError, type Me } from '../auth/accountApi.js';
import { passwordProblem, roleLabel } from '../auth/authText.js';
import { PROFILE_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { masteryBlock } from './mastery.js';
import { NAME_MAX, cleanName } from '../auth/profileText.js';

function identityCard(me: Me): HTMLElement {
  const nameText = el('p', { 'data-testid': 'profile-name' }, me.name);
  const edit = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'profile-name-edit' }, 'Modifier');
  const input = el('input', { id: 'profile-name-input', class: 'input', maxlength: String(NAME_MAX), autocomplete: 'name', 'data-testid': 'profile-name-input' }) as HTMLInputElement;
  const save = el('button', { type: 'submit', class: 'btn btn-primary btn-small', 'data-testid': 'profile-name-save' }, 'Enregistrer');
  const cancel = el('button', { type: 'button', class: 'btn btn-ghost btn-small' }, 'Annuler');
  const errBox = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const okBox = el('div', { class: 'alert alert-ok', role: 'status', hidden: '', 'data-testid': 'profile-name-ok' });
  const form = el('form', { novalidate: '', hidden: '', 'data-testid': 'profile-name-form' },
    el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'profile-name-input' }, 'Nouveau nom'), input),
    errBox,
    el('div', { class: 'nx-row nx-gap' }, save, cancel));
  const view = el('div', { class: 'nx-row nx-gap', style: 'align-items: center' }, nameText, edit);
  edit.addEventListener('click', () => { input.value = nameText.textContent ?? ''; view.hidden = true; form.hidden = false; okBox.hidden = true; input.focus(); });
  cancel.addEventListener('click', () => { form.hidden = true; view.hidden = false; errBox.hidden = true; });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    errBox.hidden = true;
    const r = cleanName(input.value);
    if (!r.ok) { errBox.textContent = r.error; errBox.hidden = false; return; }
    save.disabled = true;
    accountApi.updateName(r.name)
      .then(() => {
        nameText.textContent = r.name;
        form.hidden = true; view.hidden = false;
        okBox.textContent = 'Nom enregistré.'; okBox.hidden = false;
      })
      .catch((err) => { errBox.textContent = err instanceof AccountApiError ? err.message : 'Modification impossible. Réessayez.'; errBox.hidden = false; })
      .finally(() => { save.disabled = false; });
  });
  return el('section', { class: 'nx-card', 'data-testid': 'profile-identity' },
    el('h2', {}, 'Identité'),
    el('div', { class: 'nx-grid-2' },
      el('div', {}, el('p', { class: 'muted' }, 'Nom'), view, form, okBox),
      el('div', {}, el('p', { class: 'muted' }, 'Adresse e-mail'), el('p', {}, me.email))),
    el('div', { class: 'nx-row nx-gap' }, el('span', { class: 'badge badge-navy' }, roleLabel(me.role))),
    el('p', { class: 'muted' }, 'Le rôle et l’adresse e-mail sont gérés par l’administration.'));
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

/** PH2.2 — « Mes matières » : matières actives auxquelles le compte est inscrit (étudiant ou enseignant). */
function subjectsCard(): HTMLElement {
  const box = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement de vos matières…'));
  const load = async () => {
    try {
      const subjects = await accountApi.mySubjects();
      if (subjects.length === 0) {
        box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'my-subjects-empty' },
          el('p', {}, 'Vous n’êtes inscrit à aucune matière.'),
          el('p', { class: 'muted nx-gap' }, 'Étudiant : choisissez votre niveau sur le tableau de bord pour être inscrit aux matières de votre semestre. Les autres inscriptions sont gérées par l’administration.')));
        return;
      }
      const list = el('ul', { class: 'nx-list', 'data-testid': 'my-subjects' });
      for (const s of subjects) {
        list.append(el('li', {}, s.name,
          s.level?.name ? el('span', { class: 'muted' }, ` · ${s.level.name}`) : null,
          s.ktCourse ? el('span', { class: 'badge badge-navy', style: 'margin-left: 8px' }, 'Suivi de maîtrise') : null));
      }
      box.replaceChildren(list);
    } catch (err) {
      box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Matières indisponibles.'));
    }
  };
  void load();
  return el('section', { class: 'nx-card', 'data-testid': 'profile-subjects' }, el('h2', {}, 'Mes matières'), box);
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
    ...(me.role === 'student' || me.role === 'teacher' ? [subjectsCard()] : []),
    ...(me.role === 'student' ? [mastery] : []),
    securityCard());
  // « Ma maîtrise » concerne les étudiants seulement.
  if (me.role === 'student') void loadMastery(box);
}

void start();
