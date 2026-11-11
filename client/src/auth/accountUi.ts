// AUTH.1 — interface des comptes : barre (connexion / nom et rôle), fenêtres Connexion, Inscription,
// Mon profil, Tableau de bord (professeur) et Administration (admin). Style NEXORA (marine, rouge, cartes).
// Tout contenu venant du serveur est inséré en texte (jamais en HTML).
import { accountApi, AccountApiError, type AdminUserRow, type InviteRow, type MasteryProfile, type Me, type TeacherStudentRow } from './accountApi.js';
import { emailProblem, masteryPercent, passwordProblem, roleLabel } from './authText.js';

const STYLE_ID = 'nxa-style';
const CSS = `
#account-bar{position:fixed;top:10px;right:12px;z-index:60;display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end;max-width:calc(100vw - 24px);font-family:'Poppins',system-ui,sans-serif}
.nxa-btn{font:inherit;font-size:13px;font-weight:600;border:1px solid #021A3A;border-radius:999px;padding:6px 14px;background:#fff;color:#021A3A;cursor:pointer}
.nxa-btn:hover{background:rgba(2,26,58,.06)}
.nxa-btn.nxa-primary{background:#E3050F;border-color:#E3050F;color:#fff}
.nxa-btn.nxa-primary:hover{filter:brightness(.92)}
.nxa-btn:disabled{opacity:.55;cursor:default}
.nxa-chip{font-size:12px;color:#021A3A;background:rgba(255,255,255,.9);border:1px solid rgba(2,26,58,.15);border-radius:999px;padding:5px 10px}
#account-modal{position:fixed;inset:0;z-index:70;display:none;align-items:center;justify-content:center;background:rgba(2,26,58,.45);padding:16px;font-family:'Poppins',system-ui,sans-serif}
#account-modal.nxa-open{display:flex}
.nxa-card{background:#fff;color:#021A3A;border-radius:18px;box-shadow:0 18px 50px rgba(2,26,58,.25);width:min(640px,100%);max-height:calc(100vh - 32px);overflow:auto;padding:20px 22px}
.nxa-head{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:2px solid #E3050F;padding-bottom:8px;margin-bottom:14px}
.nxa-head h2{font-size:18px;margin:0}
.nxa-field{display:flex;flex-direction:column;gap:4px;margin-bottom:10px;font-size:13px;font-weight:500}
.nxa-field input,.nxa-field select{font:inherit;font-size:14px;border:1px solid rgba(2,26,58,.25);border-radius:10px;padding:8px 10px;color:#021A3A;background:#fff}
.nxa-hint{font-size:12px;color:#4a5a78;font-weight:400}
.nxa-error{color:#b00010;font-size:13px;margin:6px 0;min-height:1em}
.nxa-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.nxa-bar{height:8px;border-radius:6px;background:rgba(2,26,58,.1);overflow:hidden;margin-top:4px}
.nxa-bar>span{display:block;height:100%;background:#021A3A}
.nxa-bar.nxa-gap>span{background:#E3050F}
.nxa-item{padding:8px 0;border-bottom:1px solid rgba(2,26,58,.08)}
.nxa-table{width:100%;border-collapse:collapse;font-size:13px}
.nxa-table th,.nxa-table td{text-align:left;padding:7px 6px;border-bottom:1px solid rgba(2,26,58,.08);vertical-align:middle}
.nxa-table th{font-weight:600;color:#4a5a78}
.nxa-link{font:inherit;background:none;border:none;color:#021A3A;text-decoration:underline;cursor:pointer;padding:0}
.nxa-code{font-family:ui-monospace,Consolas,monospace;font-size:13px;word-break:break-all;background:#f3f5f9;border-radius:10px;padding:10px;margin:8px 0}
.nxa-section{margin:16px 0 8px;font-size:15px;font-weight:600}
.nxa-muted{color:#4a5a78;font-size:13px}
@media (max-width:600px){#account-bar{top:6px;right:8px}.nxa-card{padding:16px}}
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Array<Node | string | null | undefined>): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const child of children) {
    if (child === null || child === undefined) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function button(label: string, onClick: () => void, opts: { primary?: boolean; testId?: string } = {}): HTMLButtonElement {
  const attrs: Record<string, string> = { type: 'button', class: opts.primary ? 'nxa-btn nxa-primary' : 'nxa-btn' };
  if (opts.testId) attrs['data-testid'] = opts.testId;
  const b = el('button', attrs, label);
  b.addEventListener('click', onClick);
  return b;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  document.head.append(el('style', { id: STYLE_ID }, CSS));
}

function bar(p: number | null, gap = false): HTMLElement {
  const fill = el('span');
  fill.style.width = `${Math.round(Math.min(1, Math.max(0, p ?? 0)) * 100)}%`;
  return el('div', { class: gap ? 'nxa-bar nxa-gap' : 'nxa-bar' }, fill);
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
}

function masteryList(profile: MasteryProfile): HTMLElement {
  const wrap = el('div');
  const gaps = profile.gaps;
  const worked = profile.worked;
  if (!gaps.length && !worked.length) {
    wrap.append(el('p', { class: 'nxa-muted' }, 'Pas encore de réponses enregistrées. Répondez à quelques exercices pour voir votre maîtrise.'));
    return wrap;
  }
  wrap.append(el('div', { class: 'nxa-section' }, 'Lacunes'));
  if (!gaps.length) wrap.append(el('p', { class: 'nxa-muted' }, 'Aucune lacune marquée pour l\'instant.'));
  for (const g of gaps) {
    wrap.append(el('div', { class: 'nxa-item' }, el('div', {}, `${g.name} — ${masteryPercent(g.p)}`), bar(g.p, true)));
  }
  wrap.append(el('div', { class: 'nxa-section' }, 'Compétences travaillées'));
  for (const w of worked) {
    wrap.append(el('div', { class: 'nxa-item' }, el('div', {}, `${w.name} — ${masteryPercent(w.p)}`), bar(w.p)));
  }
  return wrap;
}

export function mountAccountUi(): void {
  ensureStyle();
  const barEl = el('div', { id: 'account-bar', role: 'navigation', 'aria-label': 'Compte' });
  const modal = el('div', { id: 'account-modal', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'account-modal-title' });
  document.body.append(barEl, modal);

  let current: Me | null = null;

  const close = () => {
    modal.classList.remove('nxa-open');
    modal.replaceChildren();
  };

  const open = (title: string, body: Node) => {
    const head = el('div', { class: 'nxa-head' },
      el('h2', { id: 'account-modal-title' }, title),
      button('Fermer', close, { testId: 'account-close' }));
    const card = el('div', { class: 'nxa-card' }, head, body);
    modal.replaceChildren(card);
    modal.classList.add('nxa-open');
    modal.onclick = (ev) => { if (ev.target === modal) close(); };
    const focusable = card.querySelector('input,button') as HTMLElement | null;
    focusable?.focus();
  };

  const refreshSession = async () => {
    try {
      current = await accountApi.me();
    } catch {
      current = null;
    }
    renderBar();
  };

  const signOut = async () => {
    try {
      await accountApi.signOut();
    } finally {
      await refreshSession();
      close();
    }
  };

  function renderBar(): void {
    barEl.replaceChildren();
    if (!current) {
      barEl.append(button('Se connecter', () => openAuth('login'), { primary: true, testId: 'account-login' }));
      return;
    }
    barEl.append(el('span', { class: 'nxa-chip', 'data-testid': 'account-user' }, `${current.name} · ${roleLabel(current.role)}`));
    barEl.append(button('Mon profil', () => void openProfile(), { testId: 'account-profile' }));
    if (current.role === 'teacher' || current.role === 'admin') {
      barEl.append(button('Tableau de bord', () => void openDashboard(), { testId: 'account-dashboard' }));
    }
    if (current.role === 'admin') {
      barEl.append(button('Administration', () => void openAdmin(), { testId: 'account-admin' }));
    }
    barEl.append(button('Déconnexion', () => void signOut(), { testId: 'account-logout' }));
  }

  function openAuth(initial: 'login' | 'register'): void {
    let mode: 'login' | 'register' = initial;
    const error = el('p', { class: 'nxa-error', role: 'alert', 'data-testid': 'account-error' });
    const submit = el('button', { type: 'submit', class: 'nxa-btn nxa-primary', 'data-testid': 'account-submit' }, mode === 'login' ? 'Se connecter' : 'Créer mon compte');
    const form = el('form', { novalidate: 'novalidate' });
    const field = (label: string, input: HTMLInputElement, hint?: string) =>
      el('label', { class: 'nxa-field' }, label, input, hint ? el('span', { class: 'nxa-hint' }, hint) : null);
    const name = el('input', { id: 'account-name', name: 'name', type: 'text', autocomplete: 'name', maxlength: '100', 'data-testid': 'account-name' });
    const email = el('input', { id: 'account-email', name: 'email', type: 'email', autocomplete: 'email', maxlength: '254', 'data-testid': 'account-email' });
    const password = el('input', { id: 'account-password', name: 'password', type: 'password', autocomplete: 'current-password', 'data-testid': 'account-password' });
    const teacherCode = el('input', { id: 'account-teacher-code', name: 'teacherCode', type: 'text', autocomplete: 'off', 'data-testid': 'account-teacher-code' });
    const nameField = field('Nom affiché', name);
    const codeField = field('Code professeur (facultatif)', teacherCode, 'Réservé aux professeurs invités.');
    const switchLink = el('button', { type: 'button', class: 'nxa-link', 'data-testid': 'account-switch' });

    const redraw = () => {
      const title = document.getElementById('account-modal-title');
      if (title) title.textContent = mode === 'login' ? 'Connexion' : 'Inscription';
      submit.textContent = mode === 'login' ? 'Se connecter' : 'Créer mon compte';
      switchLink.textContent = mode === 'login' ? 'Pas de compte ? Créer un compte' : 'Déjà inscrit ? Se connecter';
      password.autocomplete = mode === 'login' ? 'current-password' : 'new-password';
      nameField.style.display = mode === 'register' ? '' : 'none';
      codeField.style.display = mode === 'register' ? '' : 'none';
      error.textContent = '';
    };
    switchLink.addEventListener('click', () => { mode = mode === 'login' ? 'register' : 'login'; redraw(); });

    form.append(nameField, field('E-mail', email), field('Mot de passe', password, '8 caractères minimum.'), codeField, error,
      el('div', { class: 'nxa-row' }, submit, switchLink));
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      void (async () => {
        error.textContent = '';
        const mail = email.value.trim().toLowerCase();
        const pw = password.value;
        const problem = emailProblem(mail) ?? passwordProblem(pw);
        if (problem) { error.textContent = problem; return; }
        if (mode === 'register' && name.value.trim().length === 0) { error.textContent = 'Indiquez votre nom.'; return; }
        submit.disabled = true;
        try {
          if (mode === 'register') {
            const code = teacherCode.value.trim();
            await accountApi.signUp({ name: name.value.trim(), email: mail, password: pw, ...(code ? { teacherCode: code } : {}) });
          }
          await accountApi.signIn(mail, pw);
          password.value = '';
          await refreshSession();
          close();
        } catch (err) {
          error.textContent = err instanceof AccountApiError ? err.message : 'Une erreur est survenue. Réessayez.';
        } finally {
          submit.disabled = false;
        }
      })();
    });
    open(mode === 'login' ? 'Connexion' : 'Inscription', form);
    redraw();
    if (initial === 'register') name.focus();
  }

  async function openProfile(): Promise<void> {
    const body = el('div', {}, el('p', { class: 'nxa-muted' }, 'Chargement…'));
    open('Mon profil', body);
    try {
      body.replaceChildren(masteryList(await accountApi.profile()));
    } catch (err) {
      body.replaceChildren(el('p', { class: 'nxa-error', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Profil indisponible.'));
    }
  }

  async function openDashboard(): Promise<void> {
    const body = el('div', {}, el('p', { class: 'nxa-muted' }, 'Chargement…'));
    open('Tableau de bord', body);
    try {
      const rows = await accountApi.teacherStudents();
      if (!rows.length) {
        body.replaceChildren(el('p', { class: 'nxa-muted' }, 'Aucun étudiant pour l\'instant.'));
        return;
      }
      const table = el('table', { class: 'nxa-table', 'data-testid': 'dashboard-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Étudiant'), el('th', {}, 'Réponses'), el('th', {}, 'Lacunes principales'), el('th', {}, 'Dernière activité'))));
      const tbody = el('tbody');
      for (const row of rows as TeacherStudentRow[]) {
        const gaps = row.gaps === null ? 'indisponible (service KT)' : row.gaps.length ? row.gaps.map((g) => `${g.name} (${masteryPercent(g.p)})`).join(', ') : 'aucune';
        tbody.append(el('tr', {},
          el('td', {}, el('button', { type: 'button', class: 'nxa-link', 'data-testid': 'student-open' }, row.name)),
          el('td', {}, String(row.answers)),
          el('td', {}, gaps),
          el('td', {}, formatDate(row.lastActivity))));
        const link = tbody.lastElementChild?.querySelector('button');
        link?.addEventListener('click', () => void openStudent(row.id, row.name));
      }
      table.append(tbody);
      body.replaceChildren(table);
    } catch (err) {
      body.replaceChildren(el('p', { class: 'nxa-error', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Tableau de bord indisponible.'));
    }
  }

  async function openStudent(id: string, name: string): Promise<void> {
    const body = el('div', {}, el('p', { class: 'nxa-muted' }, 'Chargement…'));
    open(`Profil de ${name}`, body);
    const back = button('Retour au tableau de bord', () => void openDashboard(), { testId: 'dashboard-back' });
    try {
      const data = await accountApi.teacherStudentProfile(id);
      body.replaceChildren(el('div', { class: 'nxa-row' }, back), masteryList(data.profile));
    } catch (err) {
      body.replaceChildren(el('div', { class: 'nxa-row' }, back), el('p', { class: 'nxa-error', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Profil indisponible.'));
    }
  }

  async function openAdmin(): Promise<void> {
    const body = el('div', {}, el('p', { class: 'nxa-muted' }, 'Chargement…'));
    open('Administration', body);
    const error = el('p', { class: 'nxa-error', role: 'alert' });
    const usersBox = el('div');
    const invitesBox = el('div');
    const codeBox = el('div');

    const loadUsers = async () => {
      try {
        const users = await accountApi.adminUsers();
        usersBox.replaceChildren(usersTable(users));
      } catch (err) {
        usersBox.replaceChildren(el('p', { class: 'nxa-error' }, err instanceof AccountApiError ? err.message : 'Comptes indisponibles.'));
      }
    };
    const loadInvites = async () => {
      try {
        invitesBox.replaceChildren(invitesTable(await accountApi.invites()));
      } catch (err) {
        invitesBox.replaceChildren(el('p', { class: 'nxa-error' }, err instanceof AccountApiError ? err.message : 'Codes indisponibles.'));
      }
    };

    const usersTable = (users: AdminUserRow[]) => {
      const table = el('table', { class: 'nxa-table', 'data-testid': 'admin-users' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Nom'), el('th', {}, 'E-mail'), el('th', {}, 'Rôle'), el('th', {}, 'Statut'), el('th', {}, ''))));
      const tbody = el('tbody');
      for (const u of users) {
        const select = el('select', { 'aria-label': `Rôle de ${u.name}` }) as HTMLSelectElement;
        for (const r of ['student', 'teacher', 'admin']) {
          const opt = el('option', { value: r }, roleLabel(r));
          if (r === u.role) opt.selected = true;
          select.append(opt);
        }
        select.addEventListener('change', () => {
          error.textContent = '';
          void (async () => {
            try {
              await accountApi.setRole(u.id, select.value);
              await loadUsers();
            } catch (err) {
              error.textContent = err instanceof AccountApiError ? err.message : 'Changement de rôle impossible.';
              await loadUsers();
            }
          })();
        });
        const toggle = button(u.banned ? 'Débloquer' : 'Bloquer', () => {
          error.textContent = '';
          void (async () => {
            try {
              if (u.banned) await accountApi.unban(u.id); else await accountApi.ban(u.id);
              await loadUsers();
            } catch (err) {
              error.textContent = err instanceof AccountApiError ? err.message : 'Action impossible.';
            }
          })();
        });
        tbody.append(el('tr', {}, el('td', {}, u.name), el('td', {}, u.email), el('td', {}, select),
          el('td', {}, u.banned ? 'Bloqué' : 'Actif'), el('td', {}, toggle)));
      }
      table.append(tbody);
      return table;
    };

    const invitesTable = (rows: InviteRow[]) => {
      const now = Date.now();
      const table = el('table', { class: 'nxa-table', 'data-testid': 'admin-invites' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Créé'), el('th', {}, 'Expire'), el('th', {}, 'Utilisations'), el('th', {}, 'Statut'), el('th', {}, ''))));
      const tbody = el('tbody');
      for (const r of rows) {
        const status = r.revoked_at ? 'révoqué' : new Date(r.expires_at).getTime() <= now ? 'expiré' : r.uses >= r.max_uses ? 'épuisé' : 'valide';
        const revoke = r.revoked_at ? el('span', { class: 'nxa-muted' }, '—') : button('Révoquer', () => {
          error.textContent = '';
          void (async () => {
            try {
              await accountApi.revokeInvite(r.id);
              await loadInvites();
            } catch (err) {
              error.textContent = err instanceof AccountApiError ? err.message : 'Révocation impossible.';
            }
          })();
        });
        tbody.append(el('tr', {}, el('td', {}, formatDate(r.created_at)), el('td', {}, formatDate(r.expires_at)),
          el('td', {}, `${r.uses} / ${r.max_uses}`), el('td', {}, status), el('td', {}, revoke)));
      }
      table.append(tbody);
      return table;
    };

    const days = el('input', { type: 'number', min: '1', max: '365', value: '7', 'aria-label': 'Validité en jours' }) as HTMLInputElement;
    const uses = el('input', { type: 'number', min: '1', max: '100', value: '1', 'aria-label': 'Utilisations maximum' }) as HTMLInputElement;
    const create = button('Créer un code', () => {
      error.textContent = '';
      void (async () => {
        try {
          const created = await accountApi.createInvite(Number(days.value), Number(uses.value));
          const copy = button('Copier', () => {
            void navigator.clipboard?.writeText(created.code).then(
              () => { copy.textContent = 'Copié'; },
              () => { copy.textContent = 'Copie impossible'; },
            );
          });
          codeBox.replaceChildren(
            el('p', { class: 'nxa-muted' }, 'Code à transmettre au professeur. Il ne sera plus affiché après cette fenêtre.'),
            el('div', { class: 'nxa-code', 'data-testid': 'invite-code' }, created.code),
            copy,
          );
          await loadInvites();
        } catch (err) {
          error.textContent = err instanceof AccountApiError ? err.message : 'Création impossible.';
        }
      })();
    }, { primary: true, testId: 'invite-create' });

    body.replaceChildren(
      el('div', { class: 'nxa-section' }, 'Comptes'),
      usersBox,
      el('div', { class: 'nxa-section' }, 'Codes professeur'),
      el('div', { class: 'nxa-row' }, el('label', { class: 'nxa-muted' }, 'Jours ', days), el('label', { class: 'nxa-muted' }, 'Utilisations ', uses), create),
      codeBox,
      invitesBox,
      error,
    );
    await Promise.all([loadUsers(), loadInvites()]);
  }

  barEl.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(); });
  modal.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') close(); });
  void refreshSession();
}
