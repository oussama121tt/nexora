// UI.1 — Administration (/admin) : codes d'invitation professeur et comptes (rôle, blocage). Admin seul.
import './entry.js';
import { accountApi, AccountApiError, type AdminUserRow, type InviteRow, type Me } from '../auth/accountApi.js';
import { roleLabel } from '../auth/authText.js';
import { ADMIN_PATH } from '../auth/routing.js';
import { el, formatDate } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';

const ROLE_OPTIONS = ['student', 'teacher', 'admin'] as const;

function inviteStatus(r: InviteRow, now: number): { label: string; cls: string } {
  if (r.revoked_at) return { label: 'Révoqué', cls: 'badge' };
  if (new Date(r.expires_at).getTime() <= now) return { label: 'Expiré', cls: 'badge' };
  if (r.uses >= r.max_uses) return { label: 'Épuisé', cls: 'badge' };
  return { label: 'Valide', cls: 'badge badge-navy' };
}

/** Bloc « Codes d'invitation » : création (code affiché une fois, copie en un clic), liste, révocation. */
function invitesCard(flash: (text: string) => void): HTMLElement {
  const days = el('input', { id: 'inv-days', type: 'number', min: '1', max: '365', value: '7', class: 'input', style: 'max-width: 160px' }) as HTMLInputElement;
  const uses = el('input', { id: 'inv-uses', type: 'number', min: '1', max: '100', value: '1', class: 'input', style: 'max-width: 160px' }) as HTMLInputElement;
  const create = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'invite-create' }, 'Créer un code');
  const result = el('div', { 'data-testid': 'invite-result' });
  const errorBox = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const listBox = el('div', { class: 'nx-gap' });

  const loadList = async () => {
    listBox.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des codes…'));
    try {
      const rows = await accountApi.invites();
      if (rows.length === 0) {
        listBox.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'invites-empty' }, el('p', {}, 'Aucun code d’invitation pour le moment.')));
        return;
      }
      const now = Date.now();
      const tbody = el('tbody');
      for (const r of rows) {
        const st = inviteStatus(r, now);
        const revoke = r.revoked_at
          ? el('span', { class: 'muted' }, '—')
          : el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'invite-revoke' }, 'Révoquer');
        if (revoke instanceof HTMLButtonElement) {
          revoke.addEventListener('click', () => {
            revoke.disabled = true;
            void accountApi.revokeInvite(r.id).then(() => { flash('Code révoqué.'); return loadList(); })
              .catch((err) => { errorBox.textContent = err instanceof AccountApiError ? err.message : 'Révocation impossible.'; errorBox.hidden = false; revoke.disabled = false; });
          });
        }
        tbody.append(el('tr', {},
          el('td', {}, formatDate(r.created_at)),
          el('td', {}, formatDate(r.expires_at)),
          el('td', { class: 'num' }, `${r.uses} / ${r.max_uses}`),
          el('td', {}, el('span', { class: st.cls }, st.label)),
          el('td', {}, revoke)));
      }
      listBox.replaceChildren(el('div', { class: 'table-wrap' },
        el('table', { class: 'table', 'data-testid': 'invites-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Créé'), el('th', {}, 'Expire'), el('th', {}, 'Utilisations'), el('th', {}, 'Statut'), el('th', {}, ''))),
          tbody)));
    } catch (err) {
      listBox.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Codes indisponibles.'));
    }
  };

  create.addEventListener('click', () => {
    errorBox.hidden = true;
    const d = Number(days.value);
    const u = Number(uses.value);
    if (!Number.isInteger(d) || d < 1 || d > 365 || !Number.isInteger(u) || u < 1 || u > 100) {
      errorBox.textContent = 'Validité : 1 à 365 jours. Utilisations : 1 à 100.';
      errorBox.hidden = false;
      return;
    }
    create.disabled = true;
    void accountApi.createInvite(d, u).then((created) => {
      const copy = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'invite-copy' }, 'Copier le code');
      const confirmed = el('span', { class: 'nx-copied', role: 'status', 'data-testid': 'invite-copied' });
      copy.addEventListener('click', () => {
        void navigator.clipboard.writeText(created.code).then(
          () => { confirmed.textContent = 'Copié dans le presse-papiers ✓'; setTimeout(() => { confirmed.textContent = ''; }, 2500); },
          () => { confirmed.textContent = 'Copie impossible : sélectionnez le code à la main.'; },
        );
      });
      result.replaceChildren(
        el('p', { class: 'muted' }, 'Transmettez ce code au professeur. Il ne sera plus jamais affiché.'),
        el('div', { class: 'code-box nx-gap', 'data-testid': 'invite-code' }, created.code),
        el('div', { class: 'nx-row nx-gap' }, copy, confirmed));
      void loadList();
    }).catch((err) => {
      errorBox.textContent = err instanceof AccountApiError ? err.message : 'Création impossible.';
      errorBox.hidden = false;
    }).finally(() => { create.disabled = false; });
  });

  void loadList();
  return el('section', { class: 'nx-card', 'data-testid': 'invites-card' },
    el('h2', {}, 'Codes d’invitation professeur'),
    el('p', { class: 'muted' }, 'Un code permet à un professeur de s’inscrire. Il expire et peut être utilisé un nombre limité de fois.'),
    el('div', { class: 'nx-row nx-gap' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'inv-days' }, 'Validité (jours)'), days),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'inv-uses' }, 'Utilisations maximum'), uses),
      el('div', { style: 'align-self: flex-end' }, create)),
    errorBox,
    result,
    el('div', { class: 'nx-section-title' }, 'Codes existants'),
    listBox);
}

/** Bloc « Comptes » : rôle, blocage et déblocage. Votre propre compte ne peut pas être retiré ni bloqué. */
function usersCard(me: Me, flash: (text: string) => void): HTMLElement {
  const errorBox = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const listBox = el('div');

  const loadUsers = async () => {
    listBox.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des comptes…'));
    try {
      const users = await accountApi.adminUsers();
      if (users.length === 0) {
        listBox.replaceChildren(el('div', { class: 'nx-empty' }, el('p', {}, 'Aucun compte.')));
        return;
      }
      const tbody = el('tbody');
      for (const u of users as AdminUserRow[]) {
        const self = u.id === me.id;
        const select = el('select', { class: 'nx-select', 'aria-label': `Rôle de ${u.name}`, 'data-testid': 'user-role' }) as HTMLSelectElement;
        for (const r of ROLE_OPTIONS) {
          const opt = el('option', { value: r }, roleLabel(r));
          if (r === u.role) opt.selected = true;
          select.append(opt);
        }
        select.disabled = self;
        select.addEventListener('change', () => {
          errorBox.hidden = true;
          void accountApi.setRole(u.id, select.value).then(() => { flash(`Rôle de ${u.name} mis à jour.`); return loadUsers(); })
            .catch((err) => { errorBox.textContent = err instanceof AccountApiError ? err.message : 'Changement de rôle impossible.'; errorBox.hidden = false; void loadUsers(); });
        });
        const toggle = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'user-toggle' }, u.banned ? 'Débloquer' : 'Bloquer');
        toggle.disabled = self;
        toggle.addEventListener('click', () => {
          errorBox.hidden = true;
          const action = u.banned ? accountApi.unban(u.id) : accountApi.ban(u.id);
          void action.then(() => { flash(u.banned ? `${u.name} est débloqué.` : `${u.name} est bloqué.`); return loadUsers(); })
            .catch((err) => { errorBox.textContent = err instanceof AccountApiError ? err.message : 'Action impossible.'; errorBox.hidden = false; });
        });
        tbody.append(el('tr', {},
          el('td', {}, u.name, self ? el('span', { class: 'muted' }, ' (vous)') : ''),
          el('td', {}, u.email),
          el('td', {}, select),
          el('td', {}, el('span', { class: u.banned ? 'badge badge-red' : 'badge badge-navy' }, u.banned ? 'Bloqué' : 'Actif')),
          el('td', {}, toggle)));
      }
      listBox.replaceChildren(el('div', { class: 'table-wrap' },
        el('table', { class: 'table', 'data-testid': 'users-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Nom'), el('th', {}, 'E-mail'), el('th', {}, 'Rôle'), el('th', {}, 'Statut'), el('th', {}, ''))),
          tbody)));
    } catch (err) {
      listBox.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Comptes indisponibles.'));
    }
  };
  void loadUsers();
  return el('section', { class: 'nx-card', 'data-testid': 'users-card' },
    el('h2', {}, 'Comptes'),
    el('p', { class: 'muted' }, 'Changez le rôle, bloquez ou débloquez un compte. Votre propre compte est protégé.'),
    el('div', { class: 'nx-gap' }, errorBox),
    el('div', { class: 'nx-gap' }, listBox));
}

async function start(): Promise<void> {
  const g = await gate(ADMIN_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(ADMIN_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(ADMIN_PATH, me);
  const toast = el('div', { class: 'alert alert-ok', role: 'status', hidden: '', 'data-testid': 'admin-flash' });
  const flash = (text: string) => {
    toast.textContent = text;
    toast.hidden = false;
    setTimeout(() => { toast.hidden = true; }, 3000);
  };
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Administration'), el('h1', { class: 'page-title' }, 'Administration'))),
    toast,
    invitesCard(flash),
    usersCard(me, flash));
}

void start();
