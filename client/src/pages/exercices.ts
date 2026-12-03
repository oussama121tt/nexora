// EX.1 — Exercices (/exercices) : liste des exercices des matières de l'étudiant et résolution (/exercices?id=…).
// La correction est faite par le serveur ; la page n'a jamais la solution avant une réponse.
// Enseignant et administrateur : aperçu en lecture (ils ne répondent pas).
import './entry.js';
import { AccountApiError, type Me } from '../auth/accountApi.js';
import { EXERCISES_PATH } from '../auth/routing.js';
import { el } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { codeEditor, codeFeedbackView } from './codeEditor.js';
import { explainButton } from '../agents/explain.js';
import {
  exercisesApi, newSubmissionId, type AttemptResult, type ExerciseDetail, type ExerciseList, type ExerciseListItem,
  type ExerciseStatus, type StudentAnswer,
} from '../learning/api.js';
import {
  STATUS_LABELS, TYPE_LABELS, competencyIndicator, difficultyLabel, feedbackText, masteryLines, splitBlank,
} from '../learning/text.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);

function exerciseUrl(id: string | null): string {
  return id ? `${EXERCISES_PATH}?id=${encodeURIComponent(id)}` : EXERCISES_PATH;
}

function go(id: string | null, main: HTMLElement, me: Me): void {
  window.history.pushState({}, '', exerciseUrl(id));
  void route(main, me);
}

function statusBadge(status: ExerciseStatus): HTMLElement {
  const cls = status === 'success' ? 'badge badge-ok' : status === 'retry' ? 'badge badge-red' : 'badge';
  return el('span', { class: cls, 'data-testid': 'exercise-status' }, STATUS_LABELS[status]);
}

// ---------- Liste ----------

let lastList: ExerciseList | null = null;

async function renderList(main: HTMLElement, me: Me): Promise<void> {
  const isStudent = me.role === 'student';
  const box = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement des exercices…'));
  const statusTabs = el('div', { class: 'nx-tabs', role: 'group', 'aria-label': 'Filtrer par statut' });
  let filter: ExerciseStatus | 'all' = 'all';
  const recoCard = el('section', { class: 'nx-card', hidden: '', 'data-testid': 'reco-card' });
  main.replaceChildren(
    el('div', { class: 'nx-page-head' },
      el('div', {}, el('p', { class: 'eyebrow' }, isStudent ? 'Votre espace' : 'Aperçu'), el('h1', { class: 'page-title' }, 'Exercices'))),
    recoCard,
    el('section', { class: 'nx-card', 'data-testid': 'exercises-card' },
      el('p', { class: 'muted' }, isStudent
        ? 'Les exercices publiés dans vos matières. Votre première réponse à chaque exercice met à jour votre suivi de maîtrise.'
        : 'Aperçu des exercices publiés dans vos matières, tels que les étudiants les voient. Les réponses sont réservées aux étudiants.'),
      statusTabs,
      box));

  let data: ExerciseList;
  try {
    data = await exercisesApi.list();
    lastList = data;
    if (data.recommendations?.length) {
      recoCard.replaceChildren(
        el('h2', { style: 'margin-top: 0' }, 'Recommandé pour vous'),
        el('p', { class: 'muted' }, 'Choisis par une règle fixe et transparente (compétences les plus fragiles, difficulté adaptée), pas par un modèle de recommandation entraîné. Chaque conseil indique sa raison.'),
        el('ul', { class: 'nx-list' }, ...data.recommendations.map((r) => {
          const open = el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-testid': 'reco-open' }, 'Commencer');
          open.addEventListener('click', () => go(r.exerciseId, main, me));
          return el('li', { class: 'nx-exo-row', 'data-testid': 'reco-item' },
            el('div', { class: 'nx-exo-main' }, el('span', { class: 'nx-exo-statement' }, r.statement), el('span', { class: 'muted nx-exo-meta', 'data-testid': 'reco-reason' }, r.reason)),
            open);
        })));
      recoCard.hidden = false;
    }
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Exercices indisponibles.')));
    return;
  }

  const render = () => {
    const shown = data.exercises.filter((x) => filter === 'all' || x.status === filter);
    if (data.exercises.length === 0) {
      box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'exercises-empty' },
        el('p', {}, 'Aucun exercice publié dans vos matières pour le moment.'),
        el('p', { class: 'muted nx-gap' }, 'Les exercices apparaissent dès qu’un enseignant les publie dans une matière où vous êtes inscrit.')));
      return;
    }
    if (shown.length === 0) {
      box.replaceChildren(el('p', { class: 'muted' }, 'Aucun exercice avec ce statut.'));
      return;
    }
    const compById = new Map(data.competencies.map((c) => [c.id, c]));
    // Regroupement : matière → compétence principale (première de l'exercice), dans l'ordre reçu du serveur.
    const bySubject = new Map<string, { name: string; byComp: Map<string, ExerciseListItem[]> }>();
    for (const x of shown) {
      const s = bySubject.get(x.subject.id) ?? { name: x.subject.name, byComp: new Map() };
      const key = x.competencyIds[0] ?? 'aucune';
      s.byComp.set(key, [...(s.byComp.get(key) ?? []), x]);
      bySubject.set(x.subject.id, s);
    }
    const sections: HTMLElement[] = [];
    if (data.kt === 'unavailable') {
      sections.push(el('div', { class: 'alert', role: 'status' }, 'Le suivi de maîtrise est momentanément indisponible. Vos réponses restent enregistrées.'));
    }
    for (const s of bySubject.values()) {
      const groups: HTMLElement[] = [];
      for (const [compId, items] of s.byComp) {
        const c = compById.get(compId);
        const rows = items.map((x) => {
          const open = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'exercise-open' },
            !isStudent ? 'Aperçu' : x.status === 'todo' ? 'Commencer' : x.status === 'retry' ? 'Reprendre' : 'Revoir');
          open.addEventListener('click', () => go(x.id, main, me));
          return el('li', { class: 'nx-exo-row', 'data-testid': 'exercise-row' },
            el('div', { class: 'nx-exo-main' },
              el('span', { class: 'nx-exo-statement' }, x.statement),
              el('span', { class: 'muted nx-exo-meta' }, `${TYPE_LABELS[x.type]} · ${difficultyLabel(x.difficulty)}`)),
            isStudent ? statusBadge(x.status) : null,
            open);
        });
        groups.push(el('div', { class: 'nx-exo-group', 'data-testid': 'competency-group' },
          el('div', { class: 'nx-exo-group-head' },
            el('div', {},
              c?.group ? el('div', { class: 'eyebrow' }, c.group) : null,
              el('h3', { style: 'margin: 0' }, c?.name ?? 'Sans compétence')),
            c && isStudent ? el('span', { class: c.kt ? 'badge badge-navy' : 'badge', 'data-testid': 'competency-indicator' }, competencyIndicator(c, data.kt)) : null),
          el('ul', { class: 'nx-list' }, ...rows)));
      }
      sections.push(el('div', { class: 'nx-gap' }, el('h2', {}, s.name), ...groups));
    }
    box.replaceChildren(...sections);
  };

  const options: Array<[ExerciseStatus | 'all', string]> = [['all', 'Tous'], ['todo', 'À faire'], ['retry', 'À revoir'], ['success', 'Réussis']];
  if (isStudent) {
    for (const [value, label] of options) {
      const count = value === 'all' ? data.exercises.length : data.exercises.filter((x) => x.status === value).length;
      const b = el('button', { type: 'button', class: 'nx-tab', 'aria-pressed': String(value === filter), 'data-testid': `filter-${value}` },
        label, el('span', { class: 'nx-tab-count' }, String(count)));
      b.addEventListener('click', () => {
        filter = value;
        for (const t of statusTabs.querySelectorAll('button')) t.setAttribute('aria-pressed', String(t === b));
        render();
      });
      statusTabs.append(b);
    }
  }
  render();
}

// ---------- Résolution ----------

async function renderPlayer(main: HTMLElement, me: Me, id: string): Promise<void> {
  const isStudent = me.role === 'student';
  const back = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'exercise-back' }, '← Tous les exercices');
  back.addEventListener('click', () => go(null, main, me));
  const card = el('section', { class: 'nx-card', 'data-testid': 'exercise-player' }, el('p', { class: 'nx-loading' }, 'Chargement de l’exercice…'));
  main.replaceChildren(el('div', { class: 'nx-row' }, back), card);

  let x: ExerciseDetail;
  try {
    x = await exercisesApi.get(id);
  } catch (err) {
    card.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Exercice indisponible.')));
    return;
  }
  const startedAt = Date.now();
  let hintsShown = 0;

  // Zone de réponse selon le type.
  let readAnswer: () => StudentAnswer | null = () => null;
  const answerZone = el('div', { class: 'nx-gap', 'data-testid': 'answer-zone' });
  if (x.type === 'qcm' && x.content.choices) {
    const name = `choix-${x.id}`;
    const radios = x.content.choices.map((c, i) => {
      const input = el('input', { type: 'radio', name, id: `${name}-${i}`, value: c.id, 'data-testid': 'answer-choice' }) as HTMLInputElement;
      return { input, id: c.id, row: el('label', { class: 'nx-choice', for: `${name}-${i}` }, input, el('span', {}, c.label)) };
    });
    answerZone.append(el('fieldset', { class: 'nx-choices' }, el('legend', { class: 'muted' }, 'Choisissez une réponse'), ...radios.map((r) => r.row)));
    readAnswer = () => {
      const picked = radios.findIndex((r) => r.input.checked);
      return picked < 0 ? null : { choice_id: radios[picked].id };
    };
  } else if (x.type === 'sortie') {
    const area = el('textarea', { id: 'answer-text', class: 'input nx-mono', rows: '4', spellcheck: 'false', 'data-testid': 'answer-text', 'aria-describedby': 'answer-hint' }) as HTMLTextAreaElement;
    answerZone.append(el('div', { class: 'field' }, el('label', { for: 'answer-text' }, 'Sortie affichée par le programme'), area,
      el('span', { class: 'hint', id: 'answer-hint' }, 'Écrivez exactement ce que le programme affiche, une ligne par ligne.')));
    readAnswer = () => (area.value.trim() ? { text: area.value } : null);
  } else if (x.type === 'completer') {
    const blank = el('input', { id: 'answer-text', class: 'input nx-mono', autocomplete: 'off', spellcheck: 'false', 'data-testid': 'answer-text', style: 'max-width: 320px' }) as HTMLInputElement;
    answerZone.append(el('div', { class: 'field' }, el('label', { for: 'answer-text' }, 'Valeur du trou ___'), blank));
    readAnswer = () => (blank.value.trim() ? { text: blank.value } : null);
  } else if (x.type === 'code' && x.autoGraded) {
    const editor = codeEditor('answer-code', x.content.code ?? '', 'Votre programme Python');
    answerZone.append(editor.root);
    readAnswer = () => (editor.area.value.trim() ? { text: editor.area.value } : null);
  } else {
    answerZone.append(el('div', { class: 'alert', role: 'status' }, 'La correction automatique des exercices de programmation n’est pas activée sur ce serveur.'));
  }

  // Code affiché (pour « compléter », le trou est mis en évidence, en texte).
  let codeBlock: HTMLElement | null = null;
  if (x.content.code && x.type !== 'code') {
    if (x.type === 'completer') {
      const [before, after] = splitBlank(x.content.code);
      codeBlock = el('pre', { class: 'nx-code', 'data-testid': 'exercise-code' }, before, el('mark', { class: 'nx-blank' }, '___'), after);
    } else {
      codeBlock = el('pre', { class: 'nx-code', 'data-testid': 'exercise-code' }, x.content.code);
    }
  }

  const hintsBox = el('ol', { class: 'nx-hints', 'data-testid': 'hints' });
  const hintBtn = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'hint-next' }) as HTMLButtonElement;
  const updateHintBtn = () => {
    hintBtn.textContent = `Afficher un indice (${hintsShown}/${x.hints.length})`;
    hintBtn.hidden = hintsShown >= x.hints.length;
  };
  hintBtn.addEventListener('click', () => {
    if (hintsShown >= x.hints.length) return;
    hintsBox.append(el('li', {}, x.hints[hintsShown]));
    hintsShown += 1;
    updateHintBtn();
  });
  updateHintBtn();

  const submit = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'answer-submit' }, 'Valider ma réponse') as HTMLButtonElement;
  const result = el('div', { class: 'nx-gap', 'aria-live': 'polite', 'data-testid': 'answer-result' });
  const errorBox = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const ruleLine = el('span', { class: 'muted', 'data-testid': 'kt-rule' });
  const counted = x.attempts.length === 0
    ? 'Votre première réponse compte pour le suivi de maîtrise.'
    : `Déjà ${x.attempts.length} tentative${x.attempts.length > 1 ? 's' : ''} : les suivantes sont enregistrées dans votre historique sans modifier la maîtrise.`;

  const showSolution = async () => {
    try {
      const s = await exercisesApi.solution(x.id);
      const lines: HTMLElement[] = [];
      const right = s.solution.label ?? x.content.choices?.find((c) => c.id === s.solution.choice_id)?.label;
      if (right !== undefined) lines.push(el('p', {}, 'Bonne réponse : ', el('strong', {}, right)));
      if (s.solution.accepted?.length) lines.push(el('p', {}, 'Réponse attendue : '), el('pre', { class: 'nx-code' }, s.solution.accepted[0]));
      result.append(el('div', { class: 'nx-card-inner', 'data-testid': 'solution' }, el('h3', {}, 'Solution'), ...lines, el('p', {}, s.explanation)));
    } catch (err) {
      errorBox.textContent = errText(err, 'Solution indisponible.');
      errorBox.hidden = false;
    }
  };

  const showResult = (r: AttemptResult, submissionId: string) => {
    ruleLine.textContent = 'Les tentatives suivantes sont enregistrées dans votre historique sans modifier la maîtrise.';
    const solutionBtn = el('button', { type: 'button', class: 'btn btn-secondary btn-small', 'data-testid': 'show-solution' }, 'Voir la solution');
    solutionBtn.addEventListener('click', () => { solutionBtn.disabled = true; void showSolution(); });
    const retry = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'answer-retry' }, 'Réessayer');
    retry.addEventListener('click', () => { result.replaceChildren(); submit.disabled = false; });
    const next = nextExercise(x.id);
    const nextBtn = next ? el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-testid': 'exercise-next' }, 'Exercice suivant') : null;
    nextBtn?.addEventListener('click', () => go(next!, main, me));
    result.replaceChildren(
      el('div', { class: r.correct ? 'alert alert-ok' : 'alert', role: 'status', 'data-testid': 'answer-verdict' }, feedbackText(r)),
      ...(r.correct ? [] : [codeFeedbackView(r.feedback)].filter((n): n is HTMLElement => n !== null)),
      // AGENTS — agent d'évaluation : explication de l'erreur, à la demande.
      ...(r.correct || x.heldForQuiz ? [] : [explainButton(submissionId)]),
      ...(r.explanation ? [el('p', { 'data-testid': 'answer-explanation' }, r.explanation)] : []),
      el('ul', { class: 'nx-list nx-mastery-lines', 'data-testid': 'mastery-change' }, ...masteryLines(r).map((line) => el('li', {}, line))),
      el('div', { class: 'nx-row nx-gap' }, ...(r.correct ? [] : x.heldForQuiz ? [retry] : [retry, solutionBtn]), ...(nextBtn ? [nextBtn] : [])));
  };

  submit.addEventListener('click', () => {
    errorBox.hidden = true;
    const answer = readAnswer();
    if (!answer) {
      errorBox.textContent = 'Indiquez une réponse avant de valider.';
      errorBox.hidden = false;
      return;
    }
    submit.disabled = true;
    // Un identifiant par validation : en cas de coupure, le nouvel essai réutilise le même (aucun doublon côté serveur).
    const submissionId = newSubmissionId();
    const body = { submission_id: submissionId, answer, hints_used: hintsShown, duration_ms: Date.now() - startedAt };
    exercisesApi.submit(x.id, body)
      .catch((err) => (err instanceof AccountApiError && err.status === 0 ? exercisesApi.submit(x.id, body) : Promise.reject(err)))
      .then((r) => showResult(r, submissionId))
      .catch((err) => {
        errorBox.textContent = errText(err, 'Réponse non envoyée. Réessayez.');
        errorBox.hidden = false;
        submit.disabled = false;
      });
  });

  ruleLine.textContent = counted;
  // Aperçu enseignant ou administrateur : zone de réponse visible mais inactive.
  if (!isStudent) for (const input of answerZone.querySelectorAll('input, textarea')) (input as HTMLInputElement).disabled = true;
  const comps = x.competencies.map((c) => el('span', { class: 'badge' }, c.name));
  card.replaceChildren(
    el('div', { class: 'nx-page-head' },
      el('div', {},
        el('p', { class: 'eyebrow' }, `${x.subject.name} · ${TYPE_LABELS[x.type]} · ${difficultyLabel(x.difficulty)}`),
        el('h1', { class: 'page-title', 'data-testid': 'exercise-statement' }, x.statement))),
    el('div', { class: 'nx-row', style: 'flex-wrap: wrap; gap: 8px' }, ...comps),
    ...(codeBlock ? [codeBlock] : []),
    answerZone,
    x.hints.length ? el('div', { class: 'nx-gap' }, hintBtn, hintsBox) : el('span'),
    // DROITS : question d'un quiz en cours — le serveur retient indices, solution et explication.
    ...(x.heldForQuiz ? [el('p', { class: 'muted', 'data-testid': 'held-for-quiz' }, `Cette question fait partie du quiz « ${x.heldForQuiz} » : indices, solution et explication seront disponibles après le quiz.`)] : []),
    errorBox,
    isStudent && x.autoGraded
      ? el('div', { class: 'nx-row nx-gap' }, submit, ruleLine)
      : el('p', { class: 'muted nx-gap' }, isStudent ? '' : 'Aperçu : seuls les étudiants peuvent répondre.'),
    ...(x.solved && x.explanation ? [el('div', { class: 'alert alert-ok nx-gap' }, 'Exercice déjà réussi. ', x.explanation)] : []),
    result);
}

/** Exercice suivant dans la liste chargée (même ordre que la page de liste). */
function nextExercise(currentId: string): string | null {
  const list = lastList?.exercises ?? [];
  const i = list.findIndex((x) => x.id === currentId);
  if (i < 0) return list.find((x) => x.status !== 'success')?.id ?? null;
  return list.slice(i + 1).find((x) => x.status !== 'success')?.id ?? list[i + 1]?.id ?? null;
}

async function route(main: HTMLElement, me: Me): Promise<void> {
  const id = new URLSearchParams(window.location.search).get('id');
  if (id) {
    if (!lastList) lastList = await exercisesApi.list().catch(() => null);
    return renderPlayer(main, me, id);
  }
  return renderList(main, me);
}

async function start(): Promise<void> {
  const g = await gate(EXERCISES_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(EXERCISES_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(EXERCISES_PATH, me);
  window.addEventListener('popstate', () => void route(main, me));
  await route(main, me);
}

void start();
