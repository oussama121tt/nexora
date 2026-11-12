// UI.1 — Tableau de bord professeur (/prof) : liste des étudiants et lacunes (lecture seule). Professeur et admin.
import './entry.js';
import { accountApi, AccountApiError, type TeacherStudentRow } from '../auth/accountApi.js';
import { masteryPercent } from '../auth/authText.js';
import { TEACHER_PATH } from '../auth/routing.js';
import { el, formatDate } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { masteryBlock } from './mastery.js';

function gapsText(row: TeacherStudentRow): string {
  if (row.gaps === null) return 'indisponible (service KT arrêté)';
  // KT.4c : une lacune établie (au moins 2 réponses sur la compétence) s'affiche tout de suite.
  if (row.gaps.length > 0) return row.gaps.map((g) => `${g.name} (${masteryPercent(g.p)})`).join(', ');
  // Sans lacune, sous 5 réponses : aucune conclusion, message explicite au lieu de « aucune ».
  if (row.answers < 5) return 'Pas encore assez de réponses';
  return 'aucune';
}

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
    panel.replaceChildren(head, masteryBlock(data.profile));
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
    const nameBtn = el('button', { type: 'button', class: 'nx-link-btn', 'data-testid': 'student-open' }, row.name);
    nameBtn.addEventListener('click', () => void openDetail(row.id, row.name, panel));
    tbody.append(el('tr', {},
      el('td', {}, nameBtn),
      el('td', { class: 'num' }, String(row.answers)),
      el('td', {}, gapsText(row)),
      el('td', {}, formatDate(row.lastActivity))));
  }
  return el('div', { class: 'table-wrap' },
    el('table', { class: 'table', 'data-testid': 'students-table' },
      el('thead', {}, el('tr', {}, el('th', {}, 'Étudiant'), el('th', {}, 'Réponses'), el('th', {}, 'Lacunes principales'), el('th', {}, 'Dernière activité'))),
      tbody));
}

async function load(box: HTMLElement, panel: HTMLElement): Promise<void> {
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des étudiants…'));
  try {
    const rows = await accountApi.teacherStudents();
    if (rows.length === 0) {
      box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'students-empty' },
        el('p', {}, 'Aucun étudiant n’a encore d’activité.'),
        el('p', { class: 'muted nx-gap' }, 'La liste se remplit dès que les étudiants répondent à des exercices.')));
      return;
    }
    box.replaceChildren(studentsTable(rows, panel));
  } catch (err) {
    const retry = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'students-retry' }, 'Réessayer');
    retry.addEventListener('click', () => void load(box, panel));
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
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Espace professeur'), el('h1', { class: 'page-title' }, 'Tableau de bord'))),
    el('section', { class: 'nx-card', 'data-testid': 'students-card' },
      el('h2', {}, 'Étudiants'),
      el('p', { class: 'muted' }, 'Lecture seule : nom affiché, nombre de réponses, lacunes principales et dernière activité.'),
      el('p', { class: 'muted', 'data-testid': 'parcours-note' }, 'Parcours : Programmation Python. Les lacunes ne portent que sur ce parcours.'),
      el('div', { class: 'nx-gap' }, box)),
    panel);
  void load(box, panel);
}

void start();
