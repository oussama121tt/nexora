// UI.1 — Administration (/admin) : codes d'invitation professeur et comptes (rôle, blocage). Admin seul.
import './entry.js';
import { accountApi, AccountApiError, type AdminUserRow, type InviteRow, type Me } from '../auth/accountApi.js';
import { auditActionLabel, auditDetail } from '../auth/auditText.js';
import { roleLabel, type AccountRole } from '../auth/authText.js';
import {
  ADMIN_PAGE_SIZE, DEFAULT_FILTERS, ROLE_FILTER_LABELS, STATUS_FILTER_LABELS, accountCountText, buildAdminQuery,
  filterUsers, hasActiveFilters, paginate, parseAdminFilters, roleCounts,
  type AdminFilterState, type RoleFilter, type StatusFilter,
} from '../auth/adminFilters.js';
import { ADMIN_PATH } from '../auth/routing.js';
import { el, formatDate } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { subjectsCard } from './adminSubjects.js';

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
          el('thead', {}, el('tr', {}, el('th', {}, 'Créé'), el('th', {}, 'Expire'), el('th', {}, 'Utilisations'), el('th', {}, 'Statut'), el('th', {}, 'Actions'))),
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

/**
 * Bloc « Comptes » : filtres par rôle et statut, recherche, pagination de 20, blocage et rôle (confirmés dans la page).
 * Les filtres sont dans l'URL (/admin?role=…&status=…&q=…) : rafraîchissement et Précédent les conservent.
 * Votre propre compte est protégé.
 */
function usersCard(me: Me, flash: (text: string) => void): HTMLElement {
  const errorBox = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const search = el('input', { id: 'user-search', type: 'search', class: 'input', placeholder: 'Nom ou e-mail', autocomplete: 'off', 'data-testid': 'user-search', style: 'max-width: 320px' }) as HTMLInputElement;
  const listBox = el('div');
  const resultLine = el('p', { class: 'muted', role: 'status', 'aria-live': 'polite', 'data-testid': 'users-result' });
  let all: AdminUserRow[] = [];
  let page = 0;
  let state: AdminFilterState = parseAdminFilters(window.location.search);
  search.value = state.q;
  let onCancel: (() => void) | null = null;
  const dlg = el('dialog', { class: 'nx-dialog', 'aria-labelledby': 'user-confirm-title', 'data-testid': 'user-confirm' }) as HTMLDialogElement;
  // Fermeture par Échap, par « Annuler » ou par le navigateur : l'action annulée restaure l'état précédent.
  dlg.addEventListener('close', () => { const c = onCancel; onCancel = null; c?.(); });
  /** Demande une confirmation dans une fenêtre modale (focus gardé, Échap = Annuler). */
  const ask = (message: string, yesLabel: string, run: () => Promise<unknown>, cancel: () => void) => {
    onCancel = cancel;
    const noBtn = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'user-confirm-no' }, 'Annuler');
    const yesBtn = el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-testid': 'user-confirm-yes' }, yesLabel);
    noBtn.addEventListener('click', () => dlg.close());
    yesBtn.addEventListener('click', () => {
      onCancel = null;
      yesBtn.disabled = true;
      errorBox.hidden = true;
      void run().then(() => dlg.close()).catch((err) => {
        dlg.close();
        errorBox.textContent = err instanceof AccountApiError ? err.message : 'Action impossible.';
        errorBox.hidden = false;
        void loadUsers();
      });
    });
    dlg.replaceChildren(
      el('h2', { id: 'user-confirm-title', class: 'nx-dialog-title' }, 'Confirmer'),
      el('p', {}, message),
      el('div', { class: 'nx-row nx-dialog-actions' }, noBtn, yesBtn));
    dlg.showModal();
    noBtn.focus();
  };

  // Boutons de filtre : aria-pressed annonce l'état actif ; le nombre par rôle est mis à jour à chaque rendu.
  const roleButtons = new Map<RoleFilter, HTMLButtonElement>();
  const statusButtons = new Map<StatusFilter, HTMLButtonElement>();
  const roleTabs = el('div', { class: 'nx-tabs', role: 'group', 'aria-label': 'Filtrer par rôle' });
  for (const r of Object.keys(ROLE_FILTER_LABELS) as RoleFilter[]) {
    const count = el('span', { class: 'nx-tab-count' }, '0');
    const b = el('button', { type: 'button', class: 'nx-tab', 'aria-pressed': 'false', 'data-testid': `filter-role-${r}` }, ROLE_FILTER_LABELS[r], ' ', count);
    b.addEventListener('click', () => setFilter({ ...state, role: r }));
    roleButtons.set(r, b);
    roleTabs.append(b);
  }
  const statusTabs = el('div', { class: 'nx-tabs', role: 'group', 'aria-label': 'Filtrer par statut' });
  for (const s of Object.keys(STATUS_FILTER_LABELS) as StatusFilter[]) {
    const b = el('button', { type: 'button', class: 'nx-tab', 'aria-pressed': 'false', 'data-testid': `filter-status-${s}` }, STATUS_FILTER_LABELS[s]);
    b.addEventListener('click', () => setFilter({ ...state, status: s }));
    statusButtons.set(s, b);
    statusTabs.append(b);
  }

  const writeUrl = (replace: boolean) => {
    const url = `${window.location.pathname}${buildAdminQuery(state)}`;
    if (url === `${window.location.pathname}${window.location.search}`) return;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  };

  /** Change l'état des filtres : retour à la page 1, adresse mise à jour, rendu. Recherche : remplacement d'entrée (pas une entrée par frappe). */
  const setFilter = (next: AdminFilterState, replace = false) => {
    state = next;
    page = 0;
    if (search.value !== state.q) search.value = state.q;
    writeUrl(replace);
    render();
  };

  const render = () => {
    const counts = roleCounts(all);
    for (const [r, b] of roleButtons) {
      b.setAttribute('aria-pressed', String(state.role === r));
      const c = b.querySelector('.nx-tab-count');
      if (c) c.textContent = String(counts[r]);
    }
    for (const [s, b] of statusButtons) b.setAttribute('aria-pressed', String(state.status === s));

    const rows = filterUsers(all, state);
    const p = paginate(rows, page, ADMIN_PAGE_SIZE);
    page = p.page;
    resultLine.textContent = hasActiveFilters(state)
      ? `Filtres : ${accountCountText(rows.length)} sur ${all.length}.`
      : `${accountCountText(all.length)} au total.`;

    if (rows.length === 0) {
      const reset = el('a', { href: ADMIN_PATH, 'data-testid': 'users-reset' }, 'Réinitialiser');
      reset.addEventListener('click', (ev) => { ev.preventDefault(); setFilter({ ...DEFAULT_FILTERS }); });
      const body = all.length === 0
        ? el('p', {}, 'Aucun compte.')
        : el('p', {}, 'Aucun compte ne correspond à ces filtres. ', reset);
      listBox.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'users-empty' }, body));
      return;
    }

    const tbody = el('tbody');
    for (const u of p.rows) {
      const self = u.id === me.id;
      const select = el('select', { class: 'nx-select', 'aria-label': `Rôle de ${u.name}`, 'data-testid': 'user-role' }) as HTMLSelectElement;
      for (const r of ROLE_OPTIONS) {
        const opt = el('option', { value: r }, roleLabel(r));
        if (r === u.role) opt.selected = true;
        select.append(opt);
      }
      select.disabled = self;
      select.addEventListener('change', () => {
        const next = select.value;
        ask(`Changer le rôle de ${u.name} en « ${roleLabel(next)} » ?`, 'Confirmer',
          () => accountApi.setRole(u.id, next).then(() => { flash(`Rôle de ${u.name} mis à jour.`); return loadUsers(); }),
          () => { select.value = u.role ?? 'student'; });
      });
      const toggle = el('button', { type: 'button', class: u.banned ? 'btn btn-secondary btn-small' : 'btn btn-danger btn-small', 'data-testid': 'user-toggle' }, u.banned ? 'Débloquer' : 'Bloquer');
      toggle.disabled = self;
      toggle.addEventListener('click', () => {
        if (u.banned) {
          errorBox.hidden = true;
          void accountApi.unban(u.id).then(() => { flash(`${u.name} est débloqué.`); return loadUsers(); })
            .catch((err) => { errorBox.textContent = err instanceof AccountApiError ? err.message : 'Action impossible.'; errorBox.hidden = false; });
        } else {
          ask(`Bloquer ${u.name} ? Ses sessions seront fermées immédiatement.`, 'Bloquer',
            () => accountApi.ban(u.id).then(() => { flash(`${u.name} est bloqué.`); return loadUsers(); }),
            () => undefined);
        }
      });
      tbody.append(el('tr', {},
        el('td', {}, u.name, self ? el('span', { class: 'muted' }, ' (vous)') : ''),
        el('td', {}, u.email),
        el('td', {}, self ? roleLabel(u.role as AccountRole) : select),
        el('td', {}, el('span', { class: u.banned ? 'badge badge-red' : 'badge badge-navy' }, u.banned ? 'Bloqué' : 'Actif')),
        el('td', {}, self ? el('span', { class: 'muted' }, '—') : toggle)));
    }
    const prev = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'users-prev' }, 'Précédent') as HTMLButtonElement;
    const next = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'users-next' }, 'Suivant') as HTMLButtonElement;
    prev.disabled = p.page === 0;
    next.disabled = p.page >= p.pages - 1;
    prev.addEventListener('click', () => { page -= 1; render(); });
    next.addEventListener('click', () => { page += 1; render(); });
    listBox.replaceChildren(
      el('div', { class: 'table-wrap' },
        el('table', { class: 'table', 'data-testid': 'users-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Nom'), el('th', {}, 'E-mail'), el('th', {}, 'Rôle'), el('th', {}, 'Statut'), el('th', {}, 'Actions'))),
          tbody)),
      el('div', { class: 'nx-row nx-gap nx-pager' },
        prev,
        el('span', { class: 'muted' }, `Page ${p.page + 1} / ${p.pages} · ${accountCountText(rows.length)}`),
        next));
  };

  async function loadUsers(): Promise<void> {
    listBox.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des comptes…'));
    try {
      all = (await accountApi.adminUsers()) as AdminUserRow[];
      render();
    } catch (err) {
      listBox.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Comptes indisponibles.'));
    }
  }

  search.addEventListener('input', () => setFilter({ ...state, q: search.value }, true));
  // Précédent / Suivant du navigateur : l'état vient de l'adresse.
  window.addEventListener('popstate', () => {
    state = parseAdminFilters(window.location.search);
    search.value = state.q;
    page = 0;
    render();
  });
  void loadUsers();
  return el('section', { class: 'nx-card', 'data-testid': 'users-card' },
    el('h2', {}, 'Comptes'),
    el('p', { class: 'muted' }, 'Changez le rôle, bloquez ou débloquez un compte. Votre propre compte est protégé.'),
    el('div', { class: 'field', style: 'margin: 14px 0 12px' }, el('label', { for: 'user-search' }, 'Rechercher par nom ou e-mail'), search),
    roleTabs,
    statusTabs,
    resultLine,
    el('div', { class: 'nx-gap' }, errorBox),
    dlg,
    el('div', { class: 'nx-gap' }, listBox));
}

/** DROITS — journal des actions sensibles (lecture seule). */
function auditCard(): HTMLElement {
  const box = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement du journal…'));
  const load = async () => {
    try {
      const [rows, users, subjects] = await Promise.all([accountApi.audit(), accountApi.adminUsers().catch(() => []), accountApi.subjects(true).catch(() => [])]);
      const names = new Map<string, string>([
        ...users.map((u) => [u.id, u.name || u.email] as [string, string]),
        ...subjects.map((s) => [s.id, s.name] as [string, string]),
      ]);
      if (!rows.length) {
        box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'audit-empty' }, el('p', {}, 'Aucune action enregistrée pour le moment.')));
        return;
      }
      const tbody = el('tbody', {});
      for (const r of rows.slice(0, 50)) {
        tbody.append(el('tr', {},
          el('td', {}, formatDate(r.at)),
          el('td', {}, r.actor ?? r.actorId ?? '—'),
          el('td', {}, auditActionLabel(r.action)),
          el('td', {}, auditDetail(r, names))));
      }
      box.replaceChildren(el('div', { class: 'table-wrap' },
        el('table', { class: 'table', 'data-testid': 'audit-table' },
          el('thead', {}, el('tr', {}, el('th', {}, 'Date'), el('th', {}, 'Par'), el('th', {}, 'Action'), el('th', {}, 'Détail'))),
          tbody)));
    } catch (err) {
      box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Journal indisponible.'));
    }
  };
  void load();
  return el('section', { class: 'nx-card', 'data-testid': 'audit-card' },
    el('h2', {}, 'Journal des actions sensibles'),
    el('p', { class: 'muted' }, 'Rôles, blocages, codes professeur, niveaux, matières et inscriptions : qui a fait quoi, et quand. Lecture seule.'),
    box);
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
      el('div', {}, el('p', { class: 'eyebrow' }, 'ESPACE ADMINISTRATEUR'), el('h1', { class: 'page-title' }, 'Administration'))),
    toast,
    invitesCard(flash),
    subjectsCard(flash),
    usersCard(me, flash),
    auditCard());
}

void start();
