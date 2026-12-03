// EX.3 — Quiz de l'enseignant (/prof/evaluations) : création depuis la banque, barème, dates, tentatives,
// publication, clôture, résultats par étudiant, par question et par compétence.
import './entry.js';
import { accountApi, AccountApiError, type Subject } from '../auth/accountApi.js';
import { TEACHER_EVALUATIONS_PATH } from '../auth/routing.js';
import { el, formatDate } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { teacherApi, type BankItem } from '../learning/teacherApi.js';
import { QUIZ_STATE_LABELS, TUTOR_HELP_LABELS, isoToLocal, localToIso, quizApi, scoreText, type QuizBody, type TeacherQuizItem, type TutorHelp } from '../learning/quizApi.js';
import { TYPE_LABELS } from '../learning/text.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);
const pct = (r: number | null) => (r === null ? '—' : `${Math.round(r * 100)} %`);

async function start(): Promise<void> {
  const g = await gate(TEACHER_EVALUATIONS_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(TEACHER_EVALUATIONS_PATH, g.me);
  const main = mountFrame(TEACHER_EVALUATIONS_PATH, g.me!);
  const flash = el('div', { class: 'alert alert-ok', role: 'status', hidden: '', 'data-testid': 'quiz-flash' });
  const say = (t: string) => { flash.textContent = t; flash.hidden = false; setTimeout(() => { flash.hidden = true; }, 3000); };
  const subjectSelect = el('select', { id: 'quiz-subject', class: 'input', style: 'max-width: 460px', 'data-testid': 'quiz-subject' }) as HTMLSelectElement;
  const body = el('div');
  main.append(
    el('div', { class: 'nx-page-head' }, el('div', {}, el('p', { class: 'eyebrow' }, 'Espace professeur'), el('h1', { class: 'page-title' }, 'Évaluations'))),
    flash,
    el('section', { class: 'nx-card' }, el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'quiz-subject' }, 'Matière'), subjectSelect),
      el('p', { class: 'muted nx-gap' }, 'Composez un quiz à partir de la banque d’exercices. Dès qu’une copie est rendue, les questions et le barème sont figés.')),
    body);
  let subjects: Subject[];
  try {
    subjects = await accountApi.teacherSubjects();
  } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Matières indisponibles.')));
    return;
  }
  if (!subjects.length) {
    body.replaceChildren(el('div', { class: 'nx-card nx-empty' }, el('p', {}, 'Vous n’êtes inscrit à aucune matière.')));
    return;
  }
  for (const s of subjects) subjectSelect.append(el('option', { value: s.id }, s.name));
  const load = () => void renderSubject(body, subjectSelect.value, say);
  subjectSelect.addEventListener('change', load);
  load();
}

async function renderSubject(body: HTMLElement, subjectId: string, say: (t: string) => void): Promise<void> {
  const listBox = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement…'));
  const editor = el('section', { class: 'nx-card', hidden: '', 'data-testid': 'quiz-editor' });
  const results = el('section', { class: 'nx-card', hidden: '', 'data-testid': 'quiz-results' });
  const newBtn = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'quiz-new' }, 'Nouveau quiz');
  const reload = () => void renderList(listBox, subjectId, editor, results, say);
  newBtn.addEventListener('click', () => void openEditor(editor, subjectId, null, reload, say));
  body.replaceChildren(
    el('section', { class: 'nx-card' }, el('div', { class: 'nx-page-head' }, el('h2', { style: 'margin: 0' }, 'Quiz'), newBtn), listBox),
    editor, results);
  reload();
}

async function renderList(box: HTMLElement, subjectId: string, editor: HTMLElement, results: HTMLElement, say: (t: string) => void): Promise<void> {
  let rows: TeacherQuizItem[];
  try {
    rows = await quizApi.teacherList(subjectId);
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Quiz indisponibles.')));
    return;
  }
  if (!rows.length) {
    box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'quiz-list-empty' }, el('p', {}, 'Aucun quiz dans cette matière.')));
    return;
  }
  const reload = () => void renderList(box, subjectId, editor, results, say);
  const tbody = el('tbody');
  for (const q of rows) {
    const actions: HTMLElement[] = [];
    const edit = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'quiz-edit' }, 'Modifier');
    edit.addEventListener('click', () => void openEditor(editor, subjectId, q.id, reload, say));
    actions.push(edit);
    if (q.status === 'draft') {
      const pub = el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-testid': 'quiz-publish' }, 'Publier') as HTMLButtonElement;
      pub.addEventListener('click', () => { pub.disabled = true; quizApi.publish(q.id).then(() => { say('Quiz publié.'); reload(); }).catch((e) => { say(errText(e, 'Publication impossible.')); pub.disabled = false; }); });
      actions.unshift(pub);
    }
    if (q.status === 'published') {
      const close = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'quiz-close' }, 'Clore') as HTMLButtonElement;
      close.addEventListener('click', () => { close.disabled = true; quizApi.close(q.id).then(() => { say('Quiz clos.'); reload(); }).catch((e) => { say(errText(e, 'Action impossible.')); close.disabled = false; }); });
      actions.push(close);
    }
    if (q.status !== 'draft') {
      const res = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'quiz-results-open' }, 'Résultats');
      res.addEventListener('click', () => void openResults(results, q.id));
      actions.push(res);
    }
    tbody.append(el('tr', { 'data-testid': 'quiz-row' },
      el('td', {}, el('div', {}, q.title), el('div', { class: 'muted nx-exo-meta' }, `${q.itemCount} question${q.itemCount > 1 ? 's' : ''} · ${q.totalPoints} pts · ${q.maxAttempts} tentative${q.maxAttempts > 1 ? 's' : ''}${q.closesAt ? ` · jusqu’au ${formatDate(q.closesAt)}` : ''}`)),
      el('td', {}, el('span', { class: q.state === 'open' ? 'badge badge-navy' : 'badge', 'data-testid': 'quiz-status' }, QUIZ_STATE_LABELS[q.state])),
      el('td', { class: 'num' }, String(q.students)),
      el('td', {}, pct(q.averageRatio)),
      el('td', {}, el('div', { class: 'nx-table-actions' }, ...actions))));
  }
  box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'table', 'data-testid': 'quiz-table' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Quiz'), el('th', {}, 'État'), el('th', {}, 'Copies (étudiants)'), el('th', {}, 'Moyenne'), el('th', {}, 'Actions'))), tbody)));
}

async function openEditor(box: HTMLElement, subjectId: string, quizId: string | null, onSaved: () => void, say: (t: string) => void): Promise<void> {
  box.hidden = false;
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement de la banque…'));
  let bank: BankItem[];
  let current: Awaited<ReturnType<typeof quizApi.teacherGet>> | null = null;
  try {
    [bank, current] = await Promise.all([teacherApi.exercises(subjectId), quizId ? quizApi.teacherGet(quizId) : Promise.resolve(null)]);
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Banque indisponible.')));
    return;
  }
  const usable = bank.filter((x) => x.status !== 'archived');
  const chosen = new Map<string, number>((current?.items ?? []).map((i) => [i.exercise_id, i.points]));
  const order: string[] = (current?.items ?? []).map((i) => i.exercise_id);
  const locked = current?.itemsLocked ?? false;

  const title = el('input', { id: 'qz-title', class: 'input', maxlength: '200', value: current?.title ?? '', 'data-testid': 'qz-title' }) as HTMLInputElement;
  const instr = el('textarea', { id: 'qz-instr', class: 'input', rows: '2', maxlength: '4000' }) as HTMLTextAreaElement;
  instr.value = current?.instructions ?? '';
  const opens = el('input', { id: 'qz-opens', type: 'datetime-local', class: 'input', value: isoToLocal(current?.opens_at ?? null) }) as HTMLInputElement;
  const closes = el('input', { id: 'qz-closes', type: 'datetime-local', class: 'input', value: isoToLocal(current?.closes_at ?? null) }) as HTMLInputElement;
  const attempts = el('input', { id: 'qz-attempts', type: 'number', min: '1', max: '10', class: 'input', value: String(current?.max_attempts ?? 1), style: 'max-width: 120px' }) as HTMLInputElement;
  const solutions = el('input', { id: 'qz-sol', type: 'checkbox' }) as HTMLInputElement;
  solutions.checked = current?.show_solutions ?? true;
  const tutor = el('select', { id: 'qz-tutor', class: 'input', style: 'max-width: 460px', 'data-testid': 'qz-tutor' },
    ...(Object.keys(TUTOR_HELP_LABELS) as TutorHelp[]).map((k) => el('option', { value: k }, TUTOR_HELP_LABELS[k]))) as HTMLSelectElement;
  tutor.value = current?.tutor_help ?? 'explications';
  const err = el('div', { class: 'alert', role: 'alert', hidden: '', 'data-testid': 'qz-error' });
  const total = el('p', { class: 'muted', 'data-testid': 'qz-total' });
  const updateTotal = () => {
    const pts = [...chosen.values()].reduce((a, b) => a + b, 0);
    total.textContent = `${chosen.size} question${chosen.size > 1 ? 's' : ''}, ${pts} point${pts > 1 ? 's' : ''} au total.`;
  };

  const rows = usable.map((x) => {
    const cb = el('input', { type: 'checkbox', id: `qz-x-${x.id}`, 'data-testid': 'qz-pick' }) as HTMLInputElement;
    cb.checked = chosen.has(x.id);
    cb.disabled = locked;
    const pts = el('input', { type: 'number', min: '0.5', max: '100', step: '0.5', class: 'input', value: String(chosen.get(x.id) ?? 1), style: 'max-width: 90px', 'aria-label': 'Points' }) as HTMLInputElement;
    pts.disabled = locked;
    cb.addEventListener('change', () => {
      if (cb.checked) { chosen.set(x.id, Number(pts.value) || 1); order.push(x.id); } else { chosen.delete(x.id); order.splice(order.indexOf(x.id), 1); }
      updateTotal();
    });
    pts.addEventListener('input', () => { if (chosen.has(x.id)) chosen.set(x.id, Number(pts.value) || 1); updateTotal(); });
    return el('li', { class: 'nx-exo-row' },
      cb,
      el('label', { class: 'nx-exo-main', for: `qz-x-${x.id}` }, el('span', {}, x.statement),
        el('span', { class: 'muted nx-exo-meta' }, `${TYPE_LABELS[x.type]} · ${x.competencies.map((c) => c.name).join(', ')} · ${x.status === 'draft' ? 'brouillon (visible seulement dans le quiz)' : 'publié'}`)),
      pts);
  });
  updateTotal();

  const save = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'qz-save' }, quizId ? 'Enregistrer' : 'Créer le quiz (brouillon)') as HTMLButtonElement;
  const cancel = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fermer');
  cancel.addEventListener('click', () => { box.hidden = true; });
  save.addEventListener('click', () => {
    err.hidden = true;
    if (!title.value.trim()) { err.textContent = 'Titre requis.'; err.hidden = false; return; }
    const body: QuizBody = {
      title: title.value.trim(), instructions: instr.value.trim() || null, opens_at: localToIso(opens.value), closes_at: localToIso(closes.value),
      max_attempts: Math.min(10, Math.max(1, Number(attempts.value) || 1)), show_solutions: solutions.checked, tutor_help: tutor.value as TutorHelp,
      items: order.filter((id) => chosen.has(id)).map((id) => ({ exercise_id: id, points: chosen.get(id)! })),
    };
    save.disabled = true;
    (quizId ? quizApi.update(quizId, body) : quizApi.create(subjectId, body))
      .then(() => { say(quizId ? 'Quiz enregistré.' : 'Quiz créé en brouillon : publiez-le pour l’ouvrir aux étudiants.'); box.hidden = true; onSaved(); })
      .catch((e) => { err.textContent = errText(e, 'Enregistrement impossible.'); err.hidden = false; save.disabled = false; });
  });

  box.replaceChildren(
    el('h2', {}, quizId ? 'Modifier le quiz' : 'Nouveau quiz'),
    el('div', { class: 'field' }, el('label', { for: 'qz-title' }, 'Titre'), title),
    el('div', { class: 'field' }, el('label', { for: 'qz-instr' }, 'Consignes (facultatif)'), instr),
    el('div', { class: 'nx-row nx-gap', style: 'flex-wrap: wrap' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'qz-opens' }, 'Ouverture (facultatif)'), opens),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'qz-closes' }, 'Clôture (facultatif)'), closes),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'qz-attempts' }, 'Tentatives'), attempts)),
    el('label', { class: 'nx-check nx-gap', for: 'qz-sol' }, solutions, ' Montrer les corrections après la copie'),
    el('div', { class: 'field nx-gap' }, el('label', { for: 'qz-tutor' }, 'Aide de la tutrice pendant le quiz'), tutor),
    el('h3', { class: 'nx-gap' }, 'Questions (banque de la matière)'),
    ...(locked ? [el('p', { class: 'alert', role: 'status' }, 'Des copies ont été rendues : les questions et le barème sont figés.')] : []),
    usable.length ? el('ul', { class: 'nx-list', 'data-testid': 'qz-bank' }, ...rows) : el('p', { class: 'muted' }, 'La banque de cette matière est vide : créez d’abord des exercices.'),
    total, err,
    el('div', { class: 'nx-row nx-gap' }, save, cancel));
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function openResults(box: HTMLElement, quizId: string): Promise<void> {
  box.hidden = false;
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des résultats…'));
  try {
    const r = await quizApi.results(quizId);
    const close = el('button', { type: 'button', class: 'btn btn-ghost btn-small' }, 'Fermer');
    close.addEventListener('click', () => { box.hidden = true; });
    box.replaceChildren(
      el('div', { class: 'nx-page-head' }, el('h2', { style: 'margin: 0' }, `Résultats — ${r.quiz.title}`), close),
      el('h3', {}, 'Étudiants inscrits'),
      el('div', { class: 'table-wrap' }, el('table', { class: 'table', 'data-testid': 'quiz-results-students' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Étudiant'), el('th', {}, 'Copies'), el('th', {}, 'Meilleure note'), el('th', {}, 'Dernière note'), el('th', {}, 'Rendue le'))),
        el('tbody', {}, ...r.students.map((s) => el('tr', {},
          el('td', {}, s.name), el('td', { class: 'num' }, String(s.attempts)),
          el('td', {}, s.best === null || s.maxScore === null ? 'Pas de copie' : scoreText(s.best, s.maxScore)),
          el('td', {}, s.last === null || s.maxScore === null ? '—' : scoreText(s.last, s.maxScore)),
          el('td', {}, formatDate(s.lastAt))))))),
      el('h3', { class: 'nx-gap' }, 'Par question'),
      el('ul', { class: 'nx-list', 'data-testid': 'quiz-results-items' }, ...r.items.map((i) => el('li', {},
        el('strong', {}, `Q${i.position}. `), i.statement,
        el('div', { class: 'muted' }, `Réussite : ${pct(i.successRate)} (${i.correct}/${i.answered})${i.frequentWrongAnswers.length ? ` · Erreurs fréquentes : ${i.frequentWrongAnswers.map((w) => `« ${w.answer} » (${w.count})`).join(', ')}` : ''}`)))),
      el('h3', { class: 'nx-gap' }, 'Par compétence (du moins au mieux réussi)'),
      r.competencies.length
        ? el('ul', { class: 'nx-list', 'data-testid': 'quiz-results-competencies' }, ...r.competencies.map((c) => el('li', {}, `${c.name} : ${pct(c.successRate)} (${c.correct}/${c.answered})`)))
        : el('p', { class: 'muted' }, 'Aucune copie pour le moment.'));
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Résultats indisponibles.')));
  }
}

void start();
