// RAG.2 — Cours (/prof/cours) : documents de cours d'une matière, que la tutrice peut citer aux étudiants inscrits.
// L'enseignant dépose un PDF, DOCX, PPTX ou un fichier de code ; le serveur l'indexe aussitôt et rend compte de ce qui a été lu
// (pages sans texte, texte mal extrait). Les documents du dossier de cours (rag:ingest) sont affichés en lecture.
import './entry.js';
import { accountApi, AccountApiError, type Subject } from '../auth/accountApi.js';
import { TEACHER_COURSES_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { coursesApi, type CourseDocument, type CourseList } from '../courses/api.js';
import { STATUS_TEXT, documentMeta, formatSize, uploadSummary } from '../courses/text.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);
const ACCEPT = '.pdf,.docx,.pptx,.py,.sql,.java,.c,.h,.php,.js,.html,.css,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation';
let pollTimer: ReturnType<typeof setTimeout> | null = null;

async function start(): Promise<void> {
  const g = await gate(TEACHER_COURSES_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(TEACHER_COURSES_PATH, g.me);
  const main = mountFrame(TEACHER_COURSES_PATH, g.me!);
  const subjectSelect = el('select', { id: 'cours-subject', class: 'input', style: 'max-width: 460px', 'data-testid': 'cours-subject' }) as HTMLSelectElement;
  const body = el('div');
  main.append(
    el('div', { class: 'nx-page-head' }, el('div', {}, el('p', { class: 'eyebrow' }, 'Espace professeur'), el('h1', { class: 'page-title' }, 'Cours'))),
    el('section', { class: 'nx-card' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'cours-subject' }, 'Matière'), subjectSelect),
      el('p', { class: 'muted nx-gap' }, 'La tutrice répond aux étudiants inscrits à la matière à partir de ces documents, et cite la page, la diapositive ou la section utilisée. Le contenu des documents est traité comme une donnée, jamais comme une consigne.')),
    body);
  let subjects: Subject[] = [];
  try {
    subjects = await accountApi.teacherSubjects();
  } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Matières indisponibles.')));
    return;
  }
  if (!subjects.length) {
    body.replaceChildren(el('div', { class: 'nx-card nx-empty' }, el('p', {}, 'Vous n’êtes inscrit à aucune matière. Demandez à l’administration de vous y inscrire.')));
    return;
  }
  for (const s of subjects) subjectSelect.append(el('option', { value: s.id }, `${s.name}${s.level?.code ? ` (${s.level.code})` : ''}`));
  const fromUrl = new URLSearchParams(window.location.search).get('subject');
  if (fromUrl && subjects.some((s) => s.id === fromUrl)) subjectSelect.value = fromUrl;
  const load = () => {
    window.history.replaceState({}, '', `${TEACHER_COURSES_PATH}?subject=${encodeURIComponent(subjectSelect.value)}`);
    void renderSubject(body, subjectSelect.value);
  };
  subjectSelect.addEventListener('change', load);
  load();
}

async function renderSubject(body: HTMLElement, subjectId: string): Promise<void> {
  if (pollTimer) clearTimeout(pollTimer);
  const input = el('input', { type: 'file', id: 'cours-file', accept: ACCEPT, class: 'input', 'data-testid': 'cours-file' }) as HTMLInputElement;
  const go = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'cours-upload' }, 'Déposer le cours') as HTMLButtonElement;
  const result = el('div', { class: 'nx-gap', 'aria-live': 'polite', 'data-testid': 'cours-result' });
  const listBox = el('div', { 'data-testid': 'cours-list' }, el('p', { class: 'nx-loading' }, 'Chargement…'));

  go.addEventListener('click', () => {
    const file = input.files?.[0];
    if (!file) {
      result.replaceChildren(el('div', { class: 'alert', role: 'alert' }, 'Choisissez un fichier PDF, DOCX, PPTX ou un fichier de code.'));
      return;
    }
    go.disabled = true;
    result.replaceChildren(el('p', { class: 'nx-loading' }, `Lecture et indexation de « ${file.name} »… (quelques secondes à une minute selon la taille)`));
    coursesApi.upload(subjectId, file)
      .then(({ report, embedding }) => {
        const ok = report.status === 'indexed' || report.status === 'partial';
        result.replaceChildren(el('div', { class: ok ? 'alert alert-ok' : 'alert', role: 'status', 'data-testid': 'cours-report' },
          el('strong', {}, file.name), ...uploadSummary(report, embedding).map((l) => el('p', { style: 'margin: 4px 0 0' }, l))));
        input.value = '';
        void refresh();
      })
      .catch((err) => result.replaceChildren(el('div', { class: 'alert', role: 'alert', 'data-testid': 'cours-error' }, errText(err, 'Dépôt impossible.'))))
      .finally(() => { go.disabled = false; });
  });

  const refresh = async () => {
    if (pollTimer) clearTimeout(pollTimer);
    let data: CourseList;
    try {
      data = await coursesApi.list(subjectId);
    } catch (err) {
      listBox.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Documents indisponibles.')));
      return;
    }
    renderList(listBox, data, refresh);
    // Vecteurs en cours de calcul : actualisation toutes les 5 s tant qu'il en reste.
    if (data.embedding || data.documents.some((d) => d.pendingEmbeddings > 0 && !data.embedError)) pollTimer = setTimeout(() => void refresh(), 5000);
  };

  body.replaceChildren(
    el('section', { class: 'nx-card', 'data-testid': 'cours-upload-card' },
      el('h2', { style: 'margin-top: 0' }, 'Déposer un cours'),
      el('div', { class: 'nx-row', style: 'flex-wrap: wrap; gap: 12px; align-items: flex-end' },
        el('div', { class: 'field', style: 'margin: 0; flex: 1; min-width: 260px' }, el('label', { for: 'cours-file' }, 'Fichier (PDF, DOCX, PPTX ou code : .py, .sql, .java, .c, .php, .js, .html, .css)'), input),
        go),
      el('p', { class: 'muted nx-gap' }, 'Un fichier déposé à nouveau sous le même nom remplace l’ancienne version (rien n’est recalculé s’il est identique). Les pages scannées d’un PDF sont lues par OCR et marquées « à relire » ; celles qui restent illisibles sont signalées.'),
      result),
    el('section', { class: 'nx-card' }, el('h2', { style: 'margin-top: 0' }, 'Documents de la matière'), listBox));
  await refresh();
}

function renderList(box: HTMLElement, data: CourseList, refresh: () => Promise<void>): void {
  const head: HTMLElement[] = [];
  if (!data.embedModel) head.push(el('div', { class: 'alert', role: 'status' }, 'Recherche par le sens désactivée sur ce serveur : la tutrice trouve les cours par les mots seulement.'));
  else if (data.embedError) head.push(el('div', { class: 'alert', role: 'status', 'data-testid': 'cours-embed-error' }, `Calcul des vecteurs (${data.embedModel}) impossible pour le moment : ${data.embedError}. Les cours restent trouvables par les mots ; un nouvel essai est fait à chaque ouverture de cette page (et à chaque dépôt).`));
  else if (data.embedding) head.push(el('p', { class: 'muted', 'data-testid': 'cours-embedding' }, `Calcul des vecteurs en cours (${data.embedModel})…`));
  if (!data.documents.length) {
    box.replaceChildren(...head, el('p', { class: 'muted', 'data-testid': 'cours-empty' }, 'Aucun document pour cette matière. Déposez un premier cours ci-dessus.'));
    return;
  }
  const row = (d: CourseDocument) => {
    const actions: HTMLElement[] = [];
    if (d.origin === 'upload') {
      const del = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'cours-delete' }, 'Supprimer') as HTMLButtonElement;
      del.addEventListener('click', () => {
        if (!window.confirm(`Supprimer « ${d.title} » ? La tutrice ne pourra plus le citer.`)) return;
        del.disabled = true;
        coursesApi.remove(d.id).then(() => refresh()).catch((err) => { del.disabled = false; window.alert(errText(err, 'Suppression impossible.')); });
      });
      actions.push(del);
    }
    const problems = [
      ...(d.emptyUnits.length ? [`Sans texte : ${d.emptyUnits.slice(0, 15).join(', ')}${d.emptyUnits.length > 15 ? '…' : ''}`] : []),
      ...(d.garbledUnits.length ? [`Mal extrait : ${d.garbledUnits.slice(0, 15).join(', ')}`] : []),
      // RAG.3 — l'OCR peut se tromper : pages et confiance montrées pour relecture.
      ...(d.ocrUnits?.length ? [`Lu par OCR (à relire) : ${d.ocrUnits.slice(0, 15).map((o) => `${o.ref} (confiance ${o.confidence})`).join(', ')}${d.ocrUnits.length > 15 ? '…' : ''}`] : []),
      ...(d.status === 'ignored' && d.reason ? [d.reason] : []),
    ];
    return el('li', { class: 'nx-exo-row', 'data-testid': 'cours-row' },
      el('div', { class: 'nx-exo-main' },
        el('span', { class: 'nx-exo-statement' }, d.title),
        el('span', { class: 'muted nx-exo-meta' }, `${documentMeta(d)} · ${formatSize(d.sizeBytes)}`),
        ...(problems.length ? [el('details', {}, el('summary', { class: 'muted nx-exo-meta' }, 'Détail de la lecture'), ...problems.map((p) => el('p', { class: 'muted nx-exo-meta', style: 'margin: 2px 0' }, p)))] : [])),
      el('span', { class: d.status === 'indexed' ? 'badge badge-ok' : d.status === 'partial' ? 'badge badge-navy' : 'badge badge-red', 'data-testid': 'cours-status' }, STATUS_TEXT[d.status]),
      ...actions);
  };
  box.replaceChildren(...head, el('ul', { class: 'nx-list' }, ...data.documents.map(row)));
}

void start();
