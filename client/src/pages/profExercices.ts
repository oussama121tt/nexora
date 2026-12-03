// EX.2 — Banque d'exercices (/prof/exercices) : compétences et exercices des matières de l'enseignant,
// éditeur avec aperçu étudiant, publication, archivage, statistiques. Enseignant (ses matières) et administrateur.
import './entry.js';
import { accountApi, AccountApiError, type Subject } from '../auth/accountApi.js';
import { TEACHER_EXERCISES_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { teacherApi, type BankItem, type TeacherCompetency, type TeacherExercise } from '../learning/teacherApi.js';
import { aiContentCard, aiProvenance } from './aiContent.js';
import { emptyEditor, firstSuccessText, fromExercise, toPayload, type EditorState } from '../learning/editorModel.js';
import { TYPE_LABELS, difficultyLabel, splitBlank } from '../learning/text.js';
import type { ExerciseType } from '../learning/api.js';

const STATUS_LABEL: Record<string, string> = { draft: 'Brouillon', published: 'Publié', archived: 'Archivé' };
const errText = (err: unknown, fallback: string) => {
  if (err instanceof AccountApiError) return err.message;
  return fallback;
};

interface PageState {
  subjectId: string;
  competencies: TeacherCompetency[];
}

async function start(): Promise<void> {
  const g = await gate(TEACHER_EXERCISES_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(TEACHER_EXERCISES_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(TEACHER_EXERCISES_PATH, me);
  const flash = el('div', { class: 'alert alert-ok', role: 'status', hidden: '', 'data-testid': 'bank-flash' });
  const say = (t: string) => { flash.textContent = t; flash.hidden = false; setTimeout(() => { flash.hidden = true; }, 3000); };
  const subjectSelect = el('select', { id: 'bank-subject', class: 'input', style: 'max-width: 460px', 'data-testid': 'bank-subject' }) as HTMLSelectElement;
  const body = el('div');
  main.append(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, 'Espace professeur'), el('h1', { class: 'page-title' }, 'Banque d’exercices'))),
    flash,
    el('section', { class: 'nx-card' },
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'bank-subject' }, 'Matière'), subjectSelect),
      el('p', { class: 'muted nx-gap' }, 'Les exercices publiés sont visibles des étudiants inscrits à la matière. Seule leur première réponse à un exercice alimente le suivi de maîtrise.')),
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
    window.history.replaceState({}, '', `${TEACHER_EXERCISES_PATH}?subject=${encodeURIComponent(subjectSelect.value)}`);
    void renderSubject(body, { subjectId: subjectSelect.value, competencies: [] }, say);
  };
  subjectSelect.addEventListener('change', load);
  load();
}

async function renderSubject(body: HTMLElement, st: PageState, say: (t: string) => void): Promise<void> {
  body.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement…'));
  try {
    st.competencies = await teacherApi.competencies(st.subjectId);
  } catch (err) {
    body.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Compétences indisponibles.')));
    return;
  }
  const editorBox = el('section', { class: 'nx-card', hidden: '', 'data-testid': 'exercise-editor' });
  const statsBox = el('section', { class: 'nx-card', hidden: '', 'data-testid': 'exercise-stats' });
  const listBox = el('div', { class: 'nx-gap' });
  const reload = () => void renderList(listBox, st, editorBox, statsBox, say);
  const newBtn = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'exercise-new' }, 'Nouvel exercice');
  newBtn.addEventListener('click', () => openEditor(editorBox, st, null, reload, say));
  body.replaceChildren(
    competenciesCard(st, () => void renderSubject(body, st, say), say),
    aiContentCard(st.subjectId, st.competencies.filter((c) => !c.archived), say, reload),
    el('section', { class: 'nx-card', 'data-testid': 'bank-card' },
      el('div', { class: 'nx-page-head' }, el('h2', { style: 'margin: 0' }, 'Exercices'), newBtn),
      listBox),
    editorBox,
    statsBox);
  reload();
}

function competenciesCard(st: PageState, refresh: () => void, say: (t: string) => void): HTMLElement {
  const name = el('input', { id: 'comp-name', class: 'input', maxlength: '160', placeholder: 'Ex. Jointures SQL', 'data-testid': 'comp-name' }) as HTMLInputElement;
  const group = el('input', { id: 'comp-group', class: 'input', maxlength: '160', placeholder: 'Ex. Requêtes', style: 'max-width: 240px' }) as HTMLInputElement;
  const add = el('button', { type: 'button', class: 'btn btn-secondary', 'data-testid': 'comp-create' }, 'Ajouter la compétence');
  const err = el('div', { class: 'alert', role: 'alert', hidden: '' });
  add.addEventListener('click', () => {
    err.hidden = true;
    if (!name.value.trim()) { err.textContent = 'Nom de la compétence requis.'; err.hidden = false; return; }
    add.disabled = true;
    teacherApi.createCompetency(st.subjectId, name.value.trim(), group.value.trim() || null)
      .then(() => { say('Compétence ajoutée.'); refresh(); })
      .catch((e) => { err.textContent = errText(e, 'Ajout impossible.'); err.hidden = false; add.disabled = false; });
  });
  const active = st.competencies.filter((c) => !c.archived);
  const list = active.length
    ? el('ul', { class: 'nx-list', 'data-testid': 'comp-list' }, ...active.map((c) =>
        el('li', { class: 'nx-exo-row' },
          el('div', { class: 'nx-exo-main' },
            el('span', {}, c.name),
            el('span', { class: 'muted nx-exo-meta' }, `${c.group ? `${c.group} · ` : ''}${c.exercises} exercice${c.exercises > 1 ? 's' : ''}`)),
          el('span', { class: c.kt ? 'badge badge-navy' : 'badge' }, c.kt ? 'Suivi KT' : 'Taux de réussite'))))
    : el('p', { class: 'muted' }, 'Aucune compétence : ajoutez-en une avant de créer un exercice.');
  const details = el('details', { class: 'nx-gap', 'data-testid': 'comp-card' },
    el('summary', {}, el('strong', {}, `Compétences de la matière (${active.length})`)),
    el('p', { class: 'muted nx-gap' }, 'Les compétences « Suivi KT » sont reliées au modèle simpleKT ; les autres affichent un taux de réussite.'),
    list,
    el('div', { class: 'nx-row nx-gap', style: 'flex-wrap: wrap' },
      el('div', { class: 'field', style: 'margin: 0; flex: 1; min-width: 220px' }, el('label', { for: 'comp-name' }, 'Nouvelle compétence'), name),
      el('div', { class: 'field', style: 'margin: 0' }, el('label', { for: 'comp-group' }, 'Groupe (facultatif)'), group),
      el('div', { style: 'align-self: flex-end' }, add)),
    err);
  if (!active.length) details.open = true;
  return el('section', { class: 'nx-card' }, details);
}

async function renderList(box: HTMLElement, st: PageState, editorBox: HTMLElement, statsBox: HTMLElement, say: (t: string) => void): Promise<void> {
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des exercices…'));
  let items: BankItem[];
  try {
    items = await teacherApi.exercises(st.subjectId);
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Exercices indisponibles.')));
    return;
  }
  if (!items.length) {
    box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'bank-empty' }, el('p', {}, 'Aucun exercice dans cette matière pour le moment.')));
    return;
  }
  const reload = () => void renderList(box, st, editorBox, statsBox, say);
  const tbody = el('tbody');
  for (const x of items) {
    const edit = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'bank-edit' }, 'Modifier');
    edit.addEventListener('click', () => openEditor(editorBox, st, x.id, reload, say));
    const stats = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'bank-stats' }, 'Statistiques');
    stats.addEventListener('click', () => void openStats(statsBox, x));
    const actions: HTMLElement[] = [edit, stats];
    const statusBtn = (label: string, action: 'publish' | 'archive' | 'draft', testid: string, cls = 'btn btn-ghost btn-small') => {
      const b = el('button', { type: 'button', class: cls, 'data-testid': testid }, label) as HTMLButtonElement;
      b.addEventListener('click', () => {
        b.disabled = true;
        teacherApi.setStatus(x.id, action)
          .then(() => { say(action === 'publish' ? 'Exercice publié.' : action === 'archive' ? 'Exercice archivé.' : 'Exercice remis en brouillon.'); reload(); })
          .catch((err) => { say(errText(err, 'Action impossible.')); b.disabled = false; });
      });
      return b;
    };
    if (x.status === 'draft') actions.unshift(statusBtn('Publier', 'publish', 'bank-publish', 'btn btn-primary btn-small'));
    if (x.status === 'published') actions.push(statusBtn('Archiver', 'archive', 'bank-archive'));
    if (x.status === 'archived') actions.push(statusBtn('Remettre en brouillon', 'draft', 'bank-draft'));
    tbody.append(el('tr', { 'data-testid': 'bank-row' },
      el('td', {}, el('div', {}, x.statement), el('div', { class: 'muted nx-exo-meta' }, `${TYPE_LABELS[x.type]} · ${difficultyLabel(x.difficulty)}${x.version > 1 ? ` · v${x.version}` : ''}${x.origin === 'content' ? ' · contenu importé' : x.origin === 'ai' ? ' · proposé par l’IA, à relire' : ''}`)),
      el('td', {}, x.competencies.map((c) => c.name).join(', ') || '—'),
      el('td', {}, el('span', { class: x.status === 'published' ? 'badge badge-navy' : 'badge', 'data-testid': 'bank-status' }, STATUS_LABEL[x.status])),
      el('td', {}, firstSuccessText(x.firstCorrect, x.firstAnswers)),
      el('td', {}, el('div', { class: 'nx-table-actions' }, ...actions))));
  }
  box.replaceChildren(el('div', { class: 'table-wrap' }, el('table', { class: 'table', 'data-testid': 'bank-table' },
    el('thead', {}, el('tr', {}, el('th', {}, 'Exercice'), el('th', {}, 'Compétences'), el('th', {}, 'Statut'), el('th', {}, 'Réussite 1re réponse'), el('th', {}, 'Actions'))),
    tbody)));
}

async function openStats(box: HTMLElement, x: BankItem): Promise<void> {
  box.hidden = false;
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement des statistiques…'));
  try {
    const s = await teacherApi.stats(x.id);
    const close = el('button', { type: 'button', class: 'btn btn-ghost btn-small' }, 'Fermer');
    close.addEventListener('click', () => { box.hidden = true; });
    box.replaceChildren(
      el('div', { class: 'nx-page-head' }, el('h2', { style: 'margin: 0' }, 'Statistiques'), close),
      el('p', { class: 'muted' }, x.statement),
      el('div', { class: 'nx-grid-2 nx-gap' },
        el('div', {}, el('p', { class: 'muted' }, 'Étudiants ayant répondu'), el('p', { 'data-testid': 'stats-students' }, String(s.students))),
        el('div', {}, el('p', { class: 'muted' }, 'Réussite à la première réponse'), el('p', { 'data-testid': 'stats-first' }, firstSuccessText(s.firstCorrect, s.firstAnswers))),
        el('div', {}, el('p', { class: 'muted' }, 'Tentatives au total'), el('p', {}, String(s.attempts))),
        el('div', {}, el('p', { class: 'muted' }, 'Indices utilisés (moyenne, 1re réponse)'), el('p', {}, s.averageHints === null ? '—' : s.averageHints.toFixed(1)))),
      el('h3', { class: 'nx-gap' }, 'Réponses fausses les plus fréquentes'),
      s.frequentWrongAnswers.length
        ? el('ul', { class: 'nx-list', 'data-testid': 'stats-wrong' }, ...s.frequentWrongAnswers.map((w) => el('li', {}, el('code', { class: 'nx-mono' }, w.answer), ` — ${w.count} étudiant${w.count > 1 ? 's' : ''}`)))
        : el('p', { class: 'muted' }, 'Aucune réponse fausse enregistrée.'));
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Statistiques indisponibles.')));
  }
}

/** Éditeur : formulaire à gauche, aperçu étudiant à droite (mis à jour à chaque saisie). */
function openEditor(box: HTMLElement, st: PageState, exerciseId: string | null, onSaved: () => void, say: (t: string) => void): void {
  box.hidden = false;
  box.replaceChildren(el('p', { class: 'nx-loading' }, 'Chargement…'));
  const ready = exerciseId
    ? teacherApi.exercise(exerciseId).then((x) => ({ state: fromExercise(x), raw: x as TeacherExercise | null }))
    : Promise.resolve({ state: emptyEditor(), raw: null as TeacherExercise | null });
  void ready.then(({ state, raw }) => buildEditor(box, st, exerciseId, state, onSaved, say, raw)).catch((err) => {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Exercice indisponible.')));
  });
}

function buildEditor(box: HTMLElement, st: PageState, exerciseId: string | null, s: EditorState, onSaved: () => void, say: (t: string) => void, raw: TeacherExercise | null = null): void {
  const form = el('div', { class: 'nx-editor-form' });
  const preview = el('div', { class: 'nx-editor-preview', 'data-testid': 'editor-preview' });
  const err = el('div', { class: 'alert', role: 'alert', hidden: '', 'data-testid': 'editor-error' });

  const field = (label: string, input: HTMLElement, id: string, hint?: string) =>
    el('div', { class: 'field' }, el('label', { for: id }, label), input, hint ? el('span', { class: 'hint' }, hint) : null);

  const render = () => {
    const typeSel = el('select', { id: 'ed-type', class: 'input', 'data-testid': 'ed-type' }) as HTMLSelectElement;
    for (const t of ['qcm', 'sortie', 'completer', 'code'] as ExerciseType[]) typeSel.append(el('option', { value: t }, TYPE_LABELS[t]));
    typeSel.value = s.type;
    typeSel.addEventListener('change', () => { s.type = typeSel.value as ExerciseType; render(); });
    const diff = el('select', { id: 'ed-diff', class: 'input' }) as HTMLSelectElement;
    for (const d of [1, 2, 3]) diff.append(el('option', { value: String(d) }, difficultyLabel(d)));
    diff.value = String(s.difficulty);
    diff.addEventListener('change', () => { s.difficulty = Number(diff.value) as 1 | 2 | 3; });
    const statement = el('textarea', { id: 'ed-statement', class: 'input', rows: '2', maxlength: '4000', 'data-testid': 'ed-statement' }) as HTMLTextAreaElement;
    statement.value = s.statement;
    statement.addEventListener('input', () => { s.statement = statement.value; renderPreview(); });
    const code = el('textarea', { id: 'ed-code', class: 'input nx-mono', rows: '5', spellcheck: 'false', 'data-testid': 'ed-code' }) as HTMLTextAreaElement;
    code.value = s.code;
    code.addEventListener('input', () => { s.code = code.value; renderPreview(); });

    const typeFields: HTMLElement[] = [];
    if (s.type === 'qcm') {
      const rows = s.choices.map((c, i) => {
        const radio = el('input', { type: 'radio', name: 'ed-correct', 'aria-label': `Bonne réponse : choix ${i + 1}` }) as HTMLInputElement;
        radio.checked = s.correctIndex === i;
        radio.addEventListener('change', () => { s.correctIndex = i; renderPreview(); });
        const input = el('input', { class: 'input', value: c, maxlength: '500', 'data-testid': 'ed-choice', 'aria-label': `Choix ${i + 1}` }) as HTMLInputElement;
        input.addEventListener('input', () => { s.choices[i] = input.value; renderPreview(); });
        const del = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'aria-label': `Supprimer le choix ${i + 1}` }, '×') as HTMLButtonElement;
        del.disabled = s.choices.length <= 2;
        del.addEventListener('click', () => { s.choices.splice(i, 1); s.correctIndex = Math.min(s.correctIndex, s.choices.length - 1); render(); });
        return el('div', { class: 'nx-row', style: 'gap: 8px; align-items: center; margin-bottom: 6px' }, radio, input, del);
      });
      const addChoice = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'ed-add-choice' }, '+ Ajouter un choix') as HTMLButtonElement;
      addChoice.disabled = s.choices.length >= 6;
      addChoice.addEventListener('click', () => { s.choices.push(''); render(); });
      typeFields.push(field('Code affiché (facultatif)', code, 'ed-code'),
        el('div', { class: 'field' }, el('span', { class: 'label-like' }, 'Choix (cochez la bonne réponse ; l’ordre est mélangé pour chaque étudiant)'), ...rows, addChoice));
    } else if (s.type === 'sortie' || s.type === 'completer') {
      typeFields.push(field(s.type === 'sortie' ? 'Programme' : 'Code avec un trou ___', code, 'ed-code', s.type === 'completer' ? 'Écrivez ___ (trois tirets bas) à l’endroit du trou.' : undefined));
      const accepted = s.accepted.map((a, i) => {
        const input = s.type === 'sortie'
          ? el('textarea', { class: 'input nx-mono', rows: '2', 'data-testid': 'ed-accepted', 'aria-label': `Réponse acceptée ${i + 1}` }) as HTMLTextAreaElement
          : el('input', { class: 'input nx-mono', 'data-testid': 'ed-accepted', 'aria-label': `Réponse acceptée ${i + 1}` }) as HTMLInputElement;
        input.value = a;
        input.addEventListener('input', () => { s.accepted[i] = input.value; });
        return input;
      });
      const more = el('button', { type: 'button', class: 'btn btn-ghost btn-small' }, '+ Autre réponse acceptée');
      more.addEventListener('click', () => { s.accepted.push(''); render(); });
      typeFields.push(el('div', { class: 'field' }, el('span', { class: 'label-like' }, s.type === 'sortie' ? 'Sortie attendue (une ou plusieurs acceptées)' : 'Valeur(s) acceptée(s) pour le trou'), ...accepted, more));
    } else {
      const fn = el('input', { id: 'ed-fn', class: 'input nx-mono', value: s.functionName, style: 'max-width: 260px' }) as HTMLInputElement;
      fn.addEventListener('input', () => { s.functionName = fn.value; });
      const tests = el('textarea', { id: 'ed-tests', class: 'input nx-mono', rows: '5', spellcheck: 'false' }) as HTMLTextAreaElement;
      tests.value = s.testsJson;
      tests.addEventListener('input', () => { s.testsJson = tests.value; });
      typeFields.push(field('Code de départ', code, 'ed-code'), field('Nom de la fonction', fn, 'ed-fn'),
        field('Tests (JSON)', tests, 'ed-tests', 'Au moins 2 tests. La correction automatique de ce type arrive avec la livraison 4.'));
    }

    const comps = el('div', { class: 'nx-comp-picks', 'data-testid': 'ed-competencies' }, ...st.competencies.filter((c) => !c.archived || s.competencyIds.includes(c.id)).map((c) => {
      const cb = el('input', { type: 'checkbox', id: `ed-c-${c.id}` }) as HTMLInputElement;
      cb.checked = s.competencyIds.includes(c.id);
      cb.addEventListener('change', () => {
        s.competencyIds = cb.checked ? [...s.competencyIds, c.id] : s.competencyIds.filter((x) => x !== c.id);
        renderPreview();
      });
      return el('label', { class: 'nx-check', for: `ed-c-${c.id}` }, cb, ` ${c.name}${c.kt ? ' (suivi KT)' : ''}`);
    }));
    const hints = el('textarea', { id: 'ed-hints', class: 'input', rows: '2' }) as HTMLTextAreaElement;
    hints.value = s.hintsText;
    hints.addEventListener('input', () => { s.hintsText = hints.value; });
    const expl = el('textarea', { id: 'ed-expl', class: 'input', rows: '3', 'data-testid': 'ed-explanation' }) as HTMLTextAreaElement;
    expl.value = s.explanation;
    expl.addEventListener('input', () => { s.explanation = expl.value; });

    const save = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'ed-save' }, exerciseId ? 'Enregistrer' : 'Créer le brouillon') as HTMLButtonElement;
    const cancel = el('button', { type: 'button', class: 'btn btn-ghost' }, 'Fermer');
    cancel.addEventListener('click', () => { box.hidden = true; box.replaceChildren(); });
    save.addEventListener('click', () => {
      err.hidden = true;
      const p = toPayload(s);
      if (!p.ok) { err.textContent = p.error; err.hidden = false; return; }
      save.disabled = true;
      const op: Promise<{ id: string; version?: number; attempts?: number }> = exerciseId ? teacherApi.update(exerciseId, p.payload) : teacherApi.create(st.subjectId, p.payload);
      op.then((r) => {
        const v = r.attempts && r.attempts > 0 ? ` Nouvelle version (v${r.version}) : les résultats passés restent attachés à l’ancienne.` : '';
        say(exerciseId ? `Exercice enregistré.${v}` : 'Brouillon créé. Publiez-le pour le rendre visible des étudiants.');
        box.hidden = true;
        box.replaceChildren();
        onSaved();
      }).catch((e) => {
        const details = e instanceof AccountApiError ? e.message : 'Enregistrement impossible.';
        err.textContent = details;
        err.hidden = false;
        save.disabled = false;
      });
    });

    form.replaceChildren(
      el('div', { class: 'nx-grid-2' }, field('Type', typeSel, 'ed-type'), field('Difficulté', diff, 'ed-diff')),
      field('Énoncé', statement, 'ed-statement'),
      ...typeFields,
      el('div', { class: 'field' }, el('span', { class: 'label-like' }, 'Compétences (1 ou 2)'), comps),
      field('Indices (un par ligne, du plus général au plus précis)', hints, 'ed-hints'),
      field('Explication (montrée après une bonne réponse ou la solution)', expl, 'ed-expl'),
      err,
      el('div', { class: 'nx-row nx-gap' }, save, cancel));
    renderPreview();
  };

  const renderPreview = () => {
    const parts: HTMLElement[] = [el('p', { class: 'eyebrow' }, 'Aperçu étudiant'), el('h3', {}, s.statement || 'Énoncé…')];
    if (s.code) {
      if (s.type === 'completer') {
        const [a, b] = splitBlank(s.code);
        parts.push(el('pre', { class: 'nx-code' }, a, el('mark', { class: 'nx-blank' }, '___'), b));
      } else {
        parts.push(el('pre', { class: 'nx-code' }, s.code));
      }
    }
    if (s.type === 'qcm') parts.push(el('ul', { class: 'nx-list' }, ...s.choices.map((c, i) => el('li', {}, c || `Choix ${i + 1}`, i === s.correctIndex ? el('span', { class: 'badge badge-ok', style: 'margin-left: 8px' }, 'bonne réponse') : null))));
    if (s.type === 'sortie') parts.push(el('p', { class: 'muted' }, 'L’étudiant écrit la sortie du programme.'));
    const names = st.competencies.filter((c) => s.competencyIds.includes(c.id)).map((c) => c.name);
    parts.push(el('p', { class: 'muted' }, names.length ? `Compétences : ${names.join(', ')}` : 'Aucune compétence choisie.'));
    preview.replaceChildren(...parts);
  };

  box.replaceChildren(
    el('div', { class: 'nx-page-head' }, el('h2', { style: 'margin: 0' }, exerciseId ? 'Modifier l’exercice' : 'Nouvel exercice')),
    ...(raw?.generation ? [aiProvenance(raw)] : []),
    el('div', { class: 'nx-editor' }, form, preview));
  render();
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

void start();
