// UI.1 — Tableau de bord professeur (/prof) : liste des étudiants et lacunes (lecture seule). Professeur et admin.
// PH2.3 — un professeur ne voit que les étudiants inscrits à ses matières ; filtre par matière.
import './entry.js';
import { accountApi, AccountApiError, type Subject, type TeacherStudentRow } from '../auth/accountApi.js';
import { gapsText } from './teacherText.js';
import { TEACHER_PATH } from '../auth/routing.js';
import { el, formatDate } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { masteryBlock } from './mastery.js';
import { agentsApi, type StudentAlert } from '../agents/api.js';
import { AGENT_LABELS, SIGNAL_NOTICE, rulesText } from '../agents/text.js';

async function openDetail(id: string, name: string, panel: HTMLElement): Promise<void> {
  panel.hidden = false;
  panel.replaceChildren(
    el('div', { class: 'nx-page-head' },
      el('h2', { style: 'margin: 0' }, `Profil de ${name}`),
      el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'detail-close' }, 'Fermer le détail')),
    el('p', { class: 'nx-loading' }, 'Chargement du profil…'));
  const close = panel.querySelector<HTMLButtonElement>('[data-testid="detail-close"]');
  close?.addEventListener('click', () => { panel.hidden = true; panel.replaceChildren(); });
  try {
    const data = await accountApi.teacherStudentProfile(id);
    const head = panel.firstElementChild!;
    panel.replaceChildren(head, data.profile
      ? masteryBlock(data.profile)
      : el('p', { class: 'muted', 'data-testid': 'detail-no-kt' }, 'Aucune matière partagée n’est suivie par le moteur de Knowledge Tracing : pas de profil de maîtrise.'));
    panel.querySelector<HTMLButtonElement>('[data-testid="detail-close"]')?.addEventListener('click', () => { panel.hidden = true; panel.replaceChildren(); });
  } catch (err) {
    const message = err instanceof AccountApiError ? err.message : 'Profil indisponible.';
    panel.replaceChildren(
      el('div', { class: 'alert', role: 'alert' }, message),
      el('div', { class: 'nx-row nx-gap' }, el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'detail-close' }, 'Fermer le détail')));
    panel.querySelector<HTMLButtonElement>('[data-testid="detail-close"]')?.addEventListener('click', () => { panel.hidden = true; panel.replaceChildren(); });
  }
  panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function studentsTable(rows: TeacherStudentRow[], panel: HTMLElement): HTMLElement {
  const tbody = el('tbody');
  for (const row of rows) {
    // Sans activité, l'étudiant n'a pas encore de profil : son nom n'est pas un lien.
    let nameCell: HTMLElement;
    if (row.id) {
      const id = row.id;
      nameCell = el('button', { type: 'button', class: 'nx-link-btn', 'data-testid': 'student-open' }, row.name);
      nameCell.addEventListener('click', () => void openDetail(id, row.name, panel));
    } else {
      nameCell = el('span', {}, row.name);
    }
    tbody.append(el('tr', {},
      el('td', {}, nameCell),
      el('td', { class: 'num' }, String(row.answers)),
      el('td', {}, gapsText(row)),
      el('td', {}, formatDate(row.lastActivity)),
      el('td', { 'data-testid': 'student-subjects' }, row.subjects && row.subjects.length ? row.subjects.join(', ') : '—')));
  }
  return el('div', { class: 'table-wrap' },
    el('table', { class: 'table', 'data-testid': 'students-table' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Étudiant'), el('th', {}, 'Réponses'), el('th', {}, 'Lacunes principales'), el('th', {}, 'Dernière activité'), el('th', {}, 'Matières'))),
      tbody));
}

async function load(box: HTMLElement, panel: HTMLElement, subjectId?: string): Promise<void> {
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des étudiants…'));
  try {
    const rows = await accountApi.teacherStudents(subjectId);
    if (rows.length === 0) {
      box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'students-empty' },
        el('p', {}, 'Aucun étudiant inscrit pour le moment.'),
        el('p', { class: 'muted nx-gap' }, 'Vous voyez les étudiants inscrits à vos matières. Les inscriptions sont gérées par l’administration.')));
      return;
    }
    box.replaceChildren(studentsTable(rows, panel));
  } catch (err) {
    const retry = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'students-retry' }, 'Réessayer');
    retry.addEventListener('click', () => void load(box, panel, subjectId));
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Tableau de bord indisponible.'),
      el('div', { class: 'nx-row nx-gap' }, retry));
  }
}

async function start(): Promise<void> {
  const g = await gate(TEACHER_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(TEACHER_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(TEACHER_PATH, me);
  const box = el('div');
  const panel = el('section', { class: 'nx-card', hidden: '', 'data-testid': 'student-detail' });
  const subjectSelect = el('select', { id: 'subject-filter', class: 'input', style: 'max-width: 420px', 'data-testid': 'subject-filter' }) as HTMLSelectElement;
  const subjectsLine = el('p', { class: 'muted', 'data-testid': 'teacher-subjects' }, 'Chargement de vos matières…');
  const alertsCard = el('section', { class: 'nx-card', 'data-testid': 'alerts-card' }, el('p', { class: 'nx-loading' }, 'Chargement des signaux…'));
  void loadAlerts(alertsCard);
  subjectSelect.addEventListener('change', () => {
    panel.hidden = true;
    void load(box, panel, subjectSelect.value || undefined);
  });
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Espace professeur'), el('h1', { class: 'page-title' }, 'Tableau de bord'))),
    alertsCard,
    el('section', { class: 'nx-card', 'data-testid': 'students-card' },
      el('h2', {}, 'Étudiants'),
      el('p', { class: 'muted' }, me.role === 'admin'
        ? 'Vue administrateur : tous les étudiants. Filtrez par matière pour voir les inscrits.'
        : 'Lecture seule : étudiants inscrits à vos matières, nombre de réponses, lacunes principales et dernière activité.'),
      subjectsLine,
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'subject-filter' }, 'Matière'), subjectSelect),
      el('p', { class: 'muted', 'data-testid': 'parcours-note' }, 'Les lacunes proviennent du moteur de Knowledge Tracing, qui suit aujourd’hui le parcours Programmation Python.'),
      el('div', { class: 'nx-gap' }, box)),
    panel);
  void loadSubjects(subjectSelect, subjectsLine, me.role === 'admin');
  void load(box, panel);
}

/** Matières de l'enseignant (toutes les matières actives pour l'administrateur), dans le filtre. */
async function loadSubjects(select: HTMLSelectElement, line: HTMLElement, isAdmin: boolean): Promise<void> {
  select.replaceChildren(el('option', { value: '' }, isAdmin ? 'Tous les étudiants' : 'Toutes mes matières'));
  try {
    const subjects: Subject[] = await accountApi.teacherSubjects();
    for (const s of subjects) select.append(el('option', { value: s.id }, `${s.name}${s.level?.code ? ` (${s.level.code})` : ''}`));
    if (isAdmin) line.textContent = `${subjects.length} matière(s) active(s).`;
    else line.textContent = subjects.length
      ? `Vos matières : ${subjects.map((s) => s.name).join(', ')}.`
      : 'Vous n’êtes inscrit à aucune matière. Demandez à l’administration de vous y inscrire.';
  } catch (err) {
    line.textContent = err instanceof AccountApiError ? err.message : 'Matières indisponibles.';
  }
}

// AGENTS — signaux de l'agent de suivi, par matière ; règles affichées ; journal des agents (24 h).
async function loadAlerts(card: HTMLElement): Promise<void> {
  let subjects: Subject[];
  try {
    subjects = await accountApi.teacherSubjects();
  } catch {
    card.hidden = true;
    return;
  }
  if (!subjects.length) { card.hidden = true; return; }
  const select = el('select', { id: 'alerts-subject', class: 'input', style: 'max-width: 420px', 'data-testid': 'alerts-subject' }, ...subjects.map((s) => el('option', { value: s.id }, s.name))) as HTMLSelectElement;
  const box = el('div', { class: 'nx-gap' });
  const runsLine = el('p', { class: 'muted', 'data-testid': 'agents-runs' });
  const showClosed = el('input', { type: 'checkbox', id: 'alerts-closed' }) as HTMLInputElement;
  const render = async () => {
    box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement…'));
    try {
      const data = await agentsApi.alerts(select.value, showClosed.checked ? 'resolved' : 'active');
      const rules = el('details', {}, el('summary', { class: 'muted' }, 'Règles appliquées'), ...rulesText(data.rules.parameters).map((r) => el('p', { class: 'muted', style: 'margin: 4px 0' }, r)));
      if (!data.alerts.length) {
        box.replaceChildren(rules, el('p', { class: 'muted', 'data-testid': 'alerts-empty' }, showClosed.checked ? 'Aucun signal fermé.' : 'Aucun signal actif pour cette matière.'));
        return;
      }
      box.replaceChildren(rules, el('ul', { class: 'nx-list' }, ...data.alerts.map((a) => alertRow(a, render))));
    } catch (err) {
      box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, err instanceof AccountApiError ? err.message : 'Signaux indisponibles.'));
    }
  };
  select.addEventListener('change', () => void render());
  showClosed.addEventListener('change', () => void render());
  card.replaceChildren(
    el('h2', { style: 'margin-top: 0' }, 'Signaux de suivi'),
    el('p', { class: 'muted' }, SIGNAL_NOTICE),
    el('div', { class: 'nx-row', style: 'flex-wrap: wrap; gap: 16px; align-items: flex-end' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'alerts-subject' }, 'Matière'), select),
      el('label', { for: 'alerts-closed', class: 'nx-row', style: 'gap: 6px' }, showClosed, 'Voir les signaux fermés')),
    box, runsLine);
  await render();
  agentsApi.runs().then((runs) => {
    runsLine.textContent = runs.length
      ? `Dernières 24 h : ${runs.map((r) => `${AGENT_LABELS[r.agent] ?? r.agent} — ${r.done} traitement${r.done > 1 ? 's' : ''}${r.errors ? `, ${r.errors} en erreur` : ''}`).join(' ; ')}.`
      : 'Aucun traitement des agents ces dernières 24 h.';
  }).catch(() => { runsLine.textContent = ''; });
}

function alertRow(a: StudentAlert, refresh: () => Promise<void>): HTMLElement {
  const actions: HTMLElement[] = [];
  if (a.status !== 'resolved') {
    if (a.status === 'open') {
      const seen = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'alert-seen' }, 'Vu') as HTMLButtonElement;
      seen.addEventListener('click', () => { seen.disabled = true; agentsApi.seen(a.id).then(refresh).catch(() => { seen.disabled = false; }); });
      actions.push(seen);
    }
    const close = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'alert-resolve' }, 'Fermer') as HTMLButtonElement;
    close.addEventListener('click', () => {
      const note = window.prompt('Note de fermeture (facultative) :') ?? undefined;
      close.disabled = true;
      agentsApi.resolve(a.id, note?.trim() || undefined).then(refresh).catch(() => { close.disabled = false; });
    });
    actions.push(close);
  }
  return el('li', { class: 'nx-exo-row', 'data-testid': 'alert-row' },
    el('div', { class: 'nx-exo-main' },
      el('span', { class: 'nx-exo-statement' }, `${a.student}${a.competency ? ` · ${a.competency}` : ''}`),
      el('span', { class: 'muted nx-exo-meta' }, `${a.reason} Signal du ${formatDate(a.createdAt)}.${a.resolution ? ` Fermé : ${a.resolution}.` : ''}`)),
    el('span', { class: a.rule === 'inactivite' ? 'badge' : 'badge badge-red', 'data-testid': 'alert-rule' }, a.ruleLabel),
    ...(a.status === 'seen' ? [el('span', { class: 'badge badge-navy' }, 'Vu')] : []),
    ...actions);
}

void start();
