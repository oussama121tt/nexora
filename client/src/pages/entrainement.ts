// ENTRAÎNEMENT — /entrainement (étudiant) : dépôt de SES cours (privés), test d'entraînement généré par l'IA à partir
// d'un de ces cours (QCM ou exercices, nombre, niveau), correction par le serveur, explication des erreurs avec le
// passage du cours, « Demander à la tutrice », puis nouveau test. /entrainement?test=<id> ouvre un test.
// Rien ici ne compte dans les notes ni dans le suivi de maîtrise (simpleKT).
import './entry.js';
import { accountApi, AccountApiError, type Subject } from '../auth/accountApi.js';
import { PRACTICE_PATH } from '../auth/routing.js';
import { choiceRadio, el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { codeEditor } from './codeEditor.js';
import { uploadSummary } from '../courses/text.js';
import { practiceApi, type CourseDocumentRef, type PracticeAnswer, type PracticeConfig, type PracticeDocument, type PracticeTest } from '../practice/api.js';
import { DIFFICULTY_LABELS, correctionLines, kindHint, scoreLine, statusText, testMeta, tutorUrl } from '../practice/text.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);
const ACCEPT = '.pdf,.docx,.pptx,.py,.sql,.java,.c,.h,.php,.js,.html,.css';
let pollTimer: ReturnType<typeof setTimeout> | null = null;

async function start(): Promise<void> {
  const g = await gate(PRACTICE_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(PRACTICE_PATH, g.me);
  const main = mountFrame(PRACTICE_PATH, g.me!);
  const body = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement…'));
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Votre espace'), el('h1', { class: 'page-title' }, 'Entraînement'))),
    el('p', { class: 'muted' }, 'Choisissez un cours de vos matières, ou déposez le vôtre (il reste privé : vous seul le voyez, la tutrice l’utilise seulement avec vous), puis demandez un test d’entraînement. Les questions sont générées par l’IA à partir du document choisi et contrôlées par le serveur ; elles ne sont pas relues par un enseignant. Les résultats ne comptent ni dans vos notes ni dans le suivi de maîtrise.'),
    body);
  const testId = new URLSearchParams(window.location.search).get('test');
  if (testId) return void renderTest(body, testId);
  await renderHome(body);
}

async function renderHome(body: HTMLElement): Promise<void> {
  if (pollTimer) clearTimeout(pollTimer);
  let config: PracticeConfig; let subjects: Subject[]; let docs: PracticeDocument[]; let courses: CourseDocumentRef[];
  try {
    [config, subjects, docs, courses] = await Promise.all([practiceApi.config(), accountApi.mySubjects(), practiceApi.documents(), practiceApi.courseDocuments()]);
  } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Page indisponible.')));
    return;
  }
  body.replaceChildren(newTestCard(docs, courses, config), uploadCard(subjects, config, () => void renderHome(body)), documentsCard(docs, () => void renderHome(body)), testsCard(body));
}

function uploadCard(subjects: Subject[], config: PracticeConfig, refresh: () => void): HTMLElement {
  if (!subjects.length) {
    return el('section', { class: 'nx-card' }, el('h2', { style: 'margin-top: 0' }, 'Déposer un cours'),
      el('p', {}, 'Vous n’êtes inscrit à aucune matière : choisissez votre niveau sur le tableau de bord d’abord.'));
  }
  const subject = el('select', { class: 'input', id: 'entr-subject', 'data-testid': 'entr-subject' }) as HTMLSelectElement;
  for (const s of subjects) subject.append(el('option', { value: s.id }, s.name));
  const input = el('input', { type: 'file', id: 'entr-file', accept: ACCEPT, class: 'input', 'data-testid': 'entr-file' }) as HTMLInputElement;
  const go = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'entr-upload' }, 'Déposer') as HTMLButtonElement;
  const result = el('div', { class: 'nx-gap', 'aria-live': 'polite' });
  go.addEventListener('click', () => {
    const file = input.files?.[0];
    if (!file) { result.replaceChildren(el('div', { class: 'alert', role: 'alert' }, 'Choisissez un fichier.')); return; }
    go.disabled = true;
    result.replaceChildren(el('p', { class: 'nx-loading' }, `Lecture de « ${file.name} »… (quelques secondes à une minute ; plus si des pages scannées sont lues par OCR)`));
    practiceApi.upload(subject.value, file)
      .then(({ report, embedding }) => {
        result.replaceChildren(el('div', { class: 'alert alert-ok', role: 'status', 'data-testid': 'entr-report' }, el('strong', {}, file.name), ...uploadSummary(report, embedding).map((l) => el('p', { style: 'margin: 4px 0 0' }, l))));
        setTimeout(refresh, 1500);
      })
      .catch((err) => result.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Dépôt impossible.'))))
      .finally(() => { go.disabled = false; });
  });
  return el('section', { class: 'nx-card', 'data-testid': 'entr-upload-card' },
    el('h2', { style: 'margin-top: 0' }, 'Ou déposer mon propre cours'),
    el('div', { class: 'nx-row', style: 'flex-wrap: wrap; gap: 12px; align-items: flex-end' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'entr-subject' }, 'Matière'), subject),
      el('div', { class: 'field', style: 'margin: 0; flex: 1; min-width: 240px' }, el('label', { for: 'entr-file' }, `Fichier (PDF, DOCX, PPTX ou code ; ${config.maxMb} Mo au plus)`), input),
      go),
    result);
}

function documentsCard(docs: PracticeDocument[], refresh: () => void): HTMLElement {
  const list = el('ul', { class: 'nx-list', 'data-testid': 'entr-docs' });
  for (const d of docs) {
    const del = el('button', { type: 'button', class: 'btn btn-ghost btn-small' }, 'Supprimer') as HTMLButtonElement;
    del.addEventListener('click', () => {
      if (!window.confirm(`Supprimer « ${d.title} » ? Vos tests déjà passés restent consultables.`)) return;
      del.disabled = true;
      practiceApi.removeDocument(d.id).then(refresh).catch((err) => { del.disabled = false; window.alert(errText(err, 'Suppression impossible.')); });
    });
    const meta = [d.subject.name, d.kind.toUpperCase(), `${d.chunks} passage${d.chunks > 1 ? 's' : ''}`];
    if (d.ocrUnits.length) meta.push(`${d.ocrUnits.length} page(s) lue(s) par OCR, à vérifier`);
    if (d.emptyUnits.length) meta.push(`${d.emptyUnits.length} sans texte`);
    list.append(el('li', { class: 'nx-row', style: 'justify-content: space-between; align-items: center; gap: 12px' },
      el('div', {}, el('strong', {}, d.title), el('p', { class: 'muted', style: 'margin: 2px 0 0' }, meta.join(' · '))), del));
  }
  return el('section', { class: 'nx-card' }, el('h2', { style: 'margin-top: 0' }, 'Mes documents déposés'),
    docs.length ? list : el('p', { class: 'muted' }, 'Aucun document pour le moment.'));
}

function newTestCard(docs: PracticeDocument[], courses: CourseDocumentRef[], config: PracticeConfig, preset?: { documentId: string; kind: 'qcm' | 'exercices'; count: number; difficulty: 1 | 2 | 3; previousTestId: string; reason: string }): HTMLElement {
  const card = el('section', { class: 'nx-card', 'data-testid': 'entr-new-test' }, el('h2', { style: 'margin-top: 0' }, preset ? 'Nouveau test' : 'Créer un test d’entraînement'));
  if (!config.available) { card.append(el('div', { class: 'alert', role: 'status' }, `Génération indisponible : ${config.reason ?? 'aucun LLM configuré'}. Vos documents restent utilisables par la tutrice.`)); return card; }
  const usable = docs.filter((d) => d.chunks > 0);
  if (!usable.length && !courses.length && !preset) { card.append(el('p', { class: 'muted' }, 'Aucun cours disponible : vos matières n’ont pas encore de cours indexé, déposez le vôtre ci-dessous.')); return card; }
  // Deux sources : les cours des matières (enseignant, dossier de cours) et les documents déposés par l'étudiant.
  const doc = el('select', { class: 'input', id: 'entr-doc', 'data-testid': 'entr-doc' }) as HTMLSelectElement;
  const bySubject = new Map<string, CourseDocumentRef[]>();
  for (const c of courses) bySubject.set(c.subject.name, [...(bySubject.get(c.subject.name) ?? []), c]);
  for (const [name, list] of bySubject) {
    const g = el('optgroup', { label: `Cours — ${name}` });
    for (const c of list) g.append(el('option', { value: c.id }, c.title));
    doc.append(g);
  }
  if (usable.length) {
    const g = el('optgroup', { label: 'Mes documents déposés' });
    for (const d of usable) g.append(el('option', { value: d.id }, `${d.title} (${d.subject.name})`));
    doc.append(g);
  }
  const known = [...usable.map((d) => d.id), ...courses.map((c) => c.id)];
  const kind = el('select', { class: 'input', id: 'entr-kind', 'data-testid': 'entr-kind' }) as HTMLSelectElement;
  kind.append(el('option', { value: 'qcm' }, 'QCM'), el('option', { value: 'exercices' }, 'Exercices'));
  const count = el('input', { type: 'number', min: '1', max: '10', value: '5', class: 'input', id: 'entr-count', style: 'max-width: 100px', 'data-testid': 'entr-count' }) as HTMLInputElement;
  const level = el('select', { class: 'input', id: 'entr-level', 'data-testid': 'entr-level' }) as HTMLSelectElement;
  for (const d of [1, 2, 3] as const) level.append(el('option', { value: String(d) }, DIFFICULTY_LABELS[d]));
  if (preset) { if (known.includes(preset.documentId)) doc.value = preset.documentId; kind.value = preset.kind; count.value = String(preset.count); level.value = String(preset.difficulty); }
  const hint = el('p', { class: 'muted' });
  const refreshHint = () => { hint.textContent = kindHint(kind.value as 'qcm' | 'exercices', config.codeExercises); };
  kind.addEventListener('change', refreshHint); refreshHint();
  const go = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'entr-create' }, 'Générer le test') as HTMLButtonElement;
  const result = el('div', { 'aria-live': 'polite' });
  go.addEventListener('click', () => {
    const n = Math.max(1, Math.min(10, Number(count.value) || 5));
    go.disabled = true;
    practiceApi.create({ document_id: doc.value, kind: kind.value as 'qcm' | 'exercices', count: n, difficulty: Number(level.value) as 1 | 2 | 3, ...(preset && doc.value === preset.documentId ? { previous_test_id: preset.previousTestId } : {}) })
      .then((r) => { window.location.href = `${PRACTICE_PATH}?test=${encodeURIComponent(r.id)}`; })
      .catch((err) => { go.disabled = false; result.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Création impossible.'))); });
  });
  card.append(
    ...(preset ? [el('p', { 'data-testid': 'entr-suggestion' }, `Proposition : ${preset.reason}`)] : []),
    el('div', { class: 'nx-row', style: 'flex-wrap: wrap; gap: 12px; align-items: flex-end' },
      el('div', { class: 'field', style: 'margin: 0; flex: 1; min-width: 220px' }, el('label', { for: 'entr-doc' }, 'Document'), doc),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'entr-kind' }, 'Type'), kind),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'entr-count' }, 'Nombre (1 à 10)'), count),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'entr-level' }, 'Difficulté'), level),
      go),
    hint,
    el('p', { class: 'muted' }, 'Avec un modèle local, la génération peut prendre plusieurs minutes ; vous pouvez quitter la page et revenir.'),
    result);
  return card;
}

function testsCard(body: HTMLElement): HTMLElement {
  const box = el('div', {}, el('p', { class: 'nx-loading' }, 'Chargement…'));
  void practiceApi.tests().then((tests) => {
    if (!tests.length) { box.replaceChildren(el('p', { class: 'muted' }, 'Aucun test pour le moment.')); return; }
    const list = el('ul', { class: 'nx-list', 'data-testid': 'entr-tests' });
    for (const t of tests) {
      const a = el('a', { href: `${PRACTICE_PATH}?test=${encodeURIComponent(t.id)}` }, t.documentTitle);
      list.append(el('li', {}, a, el('span', { class: 'muted' }, ` · ${t.kind === 'qcm' ? 'QCM' : 'Exercices'} · ${DIFFICULTY_LABELS[t.difficulty]} · ${statusText(t)} · ${new Date(t.createdAt).toLocaleString('fr-FR')}`)));
    }
    box.replaceChildren(list);
    // Un test en préparation : la liste se met à jour seule.
    if (tests.some((t) => t.status === 'generating')) pollTimer = setTimeout(() => void renderHome(body), 5000);
  }).catch((err) => box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Tests indisponibles.'))));
  return el('section', { class: 'nx-card' }, el('h2', { style: 'margin-top: 0' }, 'Mes tests'), box);
}

async function renderTest(body: HTMLElement, id: string): Promise<void> {
  if (pollTimer) clearTimeout(pollTimer);
  let t: PracticeTest;
  try { t = await practiceApi.test(id); } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Test introuvable.')), el('a', { href: PRACTICE_PATH }, 'Retour à l’entraînement'));
    return;
  }
  const head = el('div', { class: 'nx-card' },
    el('a', { href: PRACTICE_PATH }, '← Entraînement'),
    el('h2', {}, `Test : ${t.documentTitle}`),
    el('p', { class: 'muted', 'data-testid': 'entr-meta' }, testMeta(t)),
    ...(t.generation.competencies.length ? [el('p', { class: 'muted' }, `Compétences du cours abordées : ${t.generation.competencies.join(', ')}`)] : []));
  if (t.status === 'generating') {
    body.replaceChildren(head, el('div', { class: 'nx-card' }, el('p', { class: 'nx-loading', 'data-testid': 'entr-generating' }, 'Préparation du test : chaque question est générée à partir d’un passage de votre cours, puis contrôlée. Cette page se met à jour seule.')));
    pollTimer = setTimeout(() => void renderTest(body, id), 4000);
    return;
  }
  if (t.status === 'failed') {
    body.replaceChildren(head, el('div', { class: 'alert', role: 'alert', 'data-testid': 'entr-failed' }, statusText({ ...t, questions: null })), rejectedBox(t, true), el('a', { href: PRACTICE_PATH, class: 'btn btn-primary' }, 'Créer un autre test'));
    return;
  }
  head.append(rejectedBox(t, false));
  if (t.status === 'ready') return renderAnswering(body, head, t);
  renderResults(body, head, t);
}

/** Raisons des questions écartées par le serveur (ouvert par défaut quand tout a échoué). */
function rejectedBox(t: PracticeTest, open: boolean): HTMLElement {
  const list = t.rejected ?? [];
  if (!list.length) return el('span');
  const d = el('details', { 'data-testid': 'entr-rejected' }, el('summary', {}, `Questions écartées par les contrôles (${list.length})${t.generation.ms ? ` · génération : ${Math.round(t.generation.ms / 1000)} s` : ''}`),
    el('ul', {}, ...list.map((r) => el('li', {}, `${r.ref} : ${r.reasons.join(' | ')}`))));
  if (open) d.setAttribute('open', '');
  return d;
}

function renderAnswering(body: HTMLElement, head: HTMLElement, t: PracticeTest): void {
  const getters: Array<() => { question_id: string; answer: PracticeAnswer } | null> = [];
  const items = t.questions.map((q) => {
    const box = el('section', { class: 'nx-card', 'data-testid': 'entr-question' }, el('p', { class: 'eyebrow' }, `Question ${q.position}${q.sourceRef ? ` · d’après ${q.sourceRef}` : ''}`), el('p', { style: 'white-space: pre-wrap' }, q.statement));
    if (q.type === 'qcm' && q.choices) {
      const name = `q-${q.id}`;
      q.choices.forEach((c, k) => {
        const { row } = choiceRadio(name, k, c, {}, 'nx-check');
        row.style.cssText = 'display: block; margin: 6px 0';
        row.querySelector('span')!.before(' ');
        box.append(row);
      });
      getters.push(() => { const r = box.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`); return r ? { question_id: q.id, answer: { choice_id: r.value } } : null; });
    } else if (q.type === 'code') {
      const ed = codeEditor(`code-${q.id}`, q.code ?? '', 'Votre fonction Python');
      box.append(ed.root);
      if (q.hints?.length) box.append(el('details', {}, el('summary', {}, 'Indices'), el('ol', {}, ...q.hints.map((h) => el('li', {}, h)))));
      getters.push(() => (ed.area.value.trim() ? { question_id: q.id, answer: { text: ed.area.value } } : null));
    } else {
      const input = el('input', { class: 'input', maxlength: '200', placeholder: 'Votre réponse (un mot ou une expression)', 'data-testid': 'entr-short' }) as HTMLInputElement;
      box.append(input);
      getters.push(() => (input.value.trim() ? { question_id: q.id, answer: { text: input.value } } : null));
    }
    return box;
  });
  const submit = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'entr-submit' }, 'Rendre ma copie') as HTMLButtonElement;
  const err = el('div', { class: 'alert', role: 'alert', hidden: '' });
  submit.addEventListener('click', () => {
    const answers = getters.map((g) => g()).filter((a): a is { question_id: string; answer: PracticeAnswer } => a !== null);
    if (answers.length < t.questions.length && !window.confirm(`${t.questions.length - answers.length} question(s) sans réponse : elles compteront fausses. Rendre quand même ?`)) return;
    submit.disabled = true;
    practiceApi.submit(t.id, answers).then(() => void renderTest(body, t.id))
      .catch((e) => { submit.disabled = false; err.textContent = errText(e, 'Envoi impossible.'); err.hidden = false; });
  });
  body.replaceChildren(head, ...items, err, el('div', { class: 'nx-row nx-gap' }, submit));
}

function renderResults(body: HTMLElement, head: HTMLElement, t: PracticeTest): void {
  const total = t.questions.length;
  const items = t.questions.map((q) => el('section', { class: 'nx-card', 'data-testid': 'entr-result' },
    el('p', { class: 'eyebrow' }, `Question ${q.position} · `, el('span', { class: q.correct ? 'badge badge-navy' : 'badge' }, q.correct ? 'Juste' : 'Faux')),
    el('p', { style: 'white-space: pre-wrap' }, q.statement),
    ...correctionLines(q).map((l) => el('p', { style: 'margin: 4px 0' }, l)),
    ...(q.type === 'code' && q.expected ? [el('details', {}, el('summary', {}, 'Solution de référence'), el('pre', { class: 'nx-code' }, q.expected))] : []),
    ...(q.explanation ? [el('p', { 'data-testid': 'entr-explanation' }, el('strong', {}, 'Pourquoi : '), q.explanation)] : []),
    ...(q.sourceExcerpt ? [el('p', { class: 'muted' }, `Dans votre cours (${q.sourceRef ?? ''}) : « ${q.sourceExcerpt} »`)] : []),
    el('a', { href: tutorUrl(q.id), class: q.correct ? 'btn btn-ghost btn-small' : 'btn btn-secondary btn-small', 'data-testid': 'entr-tutor' }, 'Demander à la tutrice de m’expliquer')));
  const next = el('div', {});
  if (t.documentId && t.suggestion) {
    void practiceApi.config().then(async (config) => {
      const [docs, courses] = await Promise.all([practiceApi.documents(), practiceApi.courseDocuments()]);
      next.replaceChildren(newTestCard(docs, courses, config, { documentId: t.documentId!, kind: t.kind, count: t.count, difficulty: t.suggestion!.difficulty, previousTestId: t.id, reason: t.suggestion!.reason }));
    }).catch(() => undefined);
  } else {
    next.replaceChildren(el('p', { class: 'muted' }, 'Le document de ce test n’existe plus : choisissez un autre cours sur la page Entraînement.'));
  }
  body.replaceChildren(head, el('div', { class: 'alert alert-ok', role: 'status', 'data-testid': 'entr-score' }, scoreLine(t.score ?? 0, total)), ...items, next);
}

void start();
