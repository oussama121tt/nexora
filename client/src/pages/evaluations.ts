// EX.3 — Évaluations (/evaluations) : quiz des matières de l'étudiant, composition, note et corrections.
// La correction est faite par le serveur ; la page ne reçoit ni solution ni indice avant la copie.
import './entry.js';
import { AccountApiError, type Me } from '../auth/accountApi.js';
import { EVALUATIONS_PATH } from '../auth/routing.js';
import { el, formatDate } from './dom.js';
import { gate, mountFrame, renderForbidden } from './frame.js';
import { newSubmissionId, type AttemptResult, type StudentAnswer } from '../learning/api.js';
import { QUIZ_STATE_LABELS, quizApi, scoreText, tutorHelpText, type QuizDetail, type QuizListItem, type QuizResult } from '../learning/quizApi.js';
import { TYPE_LABELS, feedbackText, masteryLines, splitBlank } from '../learning/text.js';
import { codeEditor, codeFeedbackView } from './codeEditor.js';

const errText = (err: unknown, fallback: string) => (err instanceof AccountApiError ? err.message : fallback);

function go(id: string | null, main: HTMLElement, me: Me): void {
  window.history.pushState({}, '', id ? `${EVALUATIONS_PATH}?id=${encodeURIComponent(id)}` : EVALUATIONS_PATH);
  void route(main, me);
}

function windowText(q: { opensAt: string | null; closesAt: string | null }): string {
  if (q.opensAt && q.closesAt) return `Du ${formatDate(q.opensAt)} au ${formatDate(q.closesAt)}`;
  if (q.closesAt) return `Jusqu’au ${formatDate(q.closesAt)}`;
  if (q.opensAt) return `À partir du ${formatDate(q.opensAt)}`;
  return 'Sans date limite';
}

async function renderList(main: HTMLElement, me: Me): Promise<void> {
  const box = el('div', { class: 'nx-gap' }, el('p', { class: 'nx-loading' }, 'Chargement des évaluations…'));
  main.replaceChildren(
    el('div', { class: 'nx-page-head' }, el('div', {}, el('p', { class: 'eyebrow' }, me.role === 'student' ? 'Votre espace' : 'Aperçu'), el('h1', { class: 'page-title' }, 'Évaluations'))),
    el('section', { class: 'nx-card', 'data-testid': 'quiz-card' },
      el('p', { class: 'muted' }, 'Les quiz publiés par vos enseignants. Une copie rendue est corrigée immédiatement.'), box));
  let list: QuizListItem[];
  try {
    list = await quizApi.list();
  } catch (err) {
    box.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Évaluations indisponibles.')));
    return;
  }
  if (!list.length) {
    box.replaceChildren(el('div', { class: 'nx-empty', 'data-testid': 'quiz-empty' }, el('p', {}, 'Aucune évaluation publiée dans vos matières pour le moment.')));
    return;
  }
  box.replaceChildren(el('ul', { class: 'nx-list' }, ...list.map((q) => {
    const last = q.submissions[q.submissions.length - 1];
    const left = q.maxAttempts - q.submissions.length;
    const open = el('button', { type: 'button', class: q.state === 'open' && left > 0 && me.role === 'student' ? 'btn btn-primary btn-small' : 'btn btn-secondary btn-small', 'data-testid': 'quiz-open' },
      me.role !== 'student' ? 'Aperçu' : q.state === 'open' && left > 0 ? (q.submissions.length ? 'Nouvelle tentative' : 'Commencer') : 'Voir');
    open.addEventListener('click', () => go(q.id, main, me));
    return el('li', { class: 'nx-exo-row', 'data-testid': 'quiz-row' },
      el('div', { class: 'nx-exo-main' },
        el('span', { class: 'nx-exo-statement' }, q.title),
        el('span', { class: 'muted nx-exo-meta' }, `${q.subject.name} · ${q.itemCount} question${q.itemCount > 1 ? 's' : ''} · ${q.totalPoints} point${q.totalPoints > 1 ? 's' : ''} · ${windowText(q)}`)),
      last ? el('span', { class: 'badge badge-navy', 'data-testid': 'quiz-score' }, `Note : ${scoreText(last.score, last.maxScore)}`) : null,
      el('span', { class: q.state === 'open' ? 'badge badge-ok' : 'badge' }, QUIZ_STATE_LABELS[q.state]),
      open);
  })));
}

function resultView(r: QuizResult, quiz: QuizDetail | null): HTMLElement {
  const byId = new Map((quiz?.items ?? []).map((i) => [i.exerciseId, i]));
  return el('div', { class: 'nx-gap', 'data-testid': 'quiz-result' },
    el('div', { class: 'alert alert-ok', role: 'status', 'data-testid': 'quiz-result-score' },
      `Copie ${r.submission.attemptNo} rendue : ${scoreText(r.submission.score, r.submission.maxScore)} (${r.submission.correctCount}/${r.submission.itemCount} bonnes réponses).`),
    el('ul', { class: 'nx-list nx-mastery-lines' }, ...masteryLines({ ...r, created: true, correct: true, attemptNo: 1, countedForKt: true, feedback: { kind: 'completer' }, explanation: null }).map((l) => el('li', {}, l))),
    ...r.items.map((it) => {
      const item = byId.get(it.exerciseId);
      const sol: HTMLElement[] = [];
      const right = it.solution?.label ?? item?.content.choices?.find((c) => c.id === it.solution?.choice_id)?.label;
      if (right !== undefined) sol.push(el('p', {}, 'Bonne réponse : ', el('strong', {}, right)));
      if (it.solution?.accepted?.length) sol.push(el('p', {}, 'Réponse attendue : ', el('code', { class: 'nx-mono' }, it.solution.accepted[0])));
      return el('div', { class: 'nx-exo-group', 'data-testid': 'quiz-result-item' },
        el('div', { class: 'nx-exo-group-head' },
          el('strong', {}, `Question ${it.position}${item ? ` — ${item.statement}` : ''}`),
          el('span', { class: it.correct ? 'badge badge-ok' : 'badge badge-red' }, `${it.answered ? (it.correct ? 'Juste' : 'Faux') : 'Sans réponse'} · ${it.earned}/${it.points}`)),
        ...(it.feedback?.kind === 'code' ? [el('p', {}, feedbackText({ correct: it.correct, feedback: it.feedback } as AttemptResult))] : []),
        ...(it.feedback && !it.correct ? [codeFeedbackView(it.feedback)].filter((n): n is HTMLElement => n !== null) : []),
        ...sol,
        it.explanation ? el('p', { class: 'muted' }, it.explanation) : null);
    }));
}

async function renderQuiz(main: HTMLElement, me: Me, id: string): Promise<void> {
  const back = el('button', { type: 'button', class: 'btn btn-ghost btn-small', 'data-testid': 'quiz-back' }, '← Toutes les évaluations');
  back.addEventListener('click', () => go(null, main, me));
  const card = el('section', { class: 'nx-card', 'data-testid': 'quiz-player' }, el('p', { class: 'nx-loading' }, 'Chargement…'));
  main.replaceChildren(el('div', { class: 'nx-row' }, back), card);
  let quiz: QuizDetail;
  try {
    quiz = await quizApi.get(id);
  } catch (err) {
    card.replaceChildren(el('div', { class: 'alert', role: 'alert' }, errText(err, 'Évaluation indisponible.')));
    return;
  }
  const head = el('div', { class: 'nx-page-head' }, el('div', {},
    el('p', { class: 'eyebrow' }, `${quiz.subject.name} · ${QUIZ_STATE_LABELS[quiz.state]} · ${windowText(quiz)}`),
    el('h1', { class: 'page-title' }, quiz.title)));
  const info = el('p', { class: 'muted' }, `${quiz.attemptsUsed} / ${quiz.maxAttempts} tentative${quiz.maxAttempts > 1 ? 's' : ''} utilisée${quiz.attemptsUsed > 1 ? 's' : ''}.${quiz.instructions ? ` ${quiz.instructions}` : ''}${tutorHelpText(quiz.tutorHelp) ? ` ${tutorHelpText(quiz.tutorHelp)}` : ''}`);

  if (!quiz.canAnswer && me.role === 'student') {
    const parts: HTMLElement[] = [head, info];
    if (quiz.state === 'upcoming') parts.push(el('div', { class: 'alert', role: 'status' }, 'Ce quiz n’est pas encore ouvert.'));
    if (quiz.attemptsUsed > 0) {
      try {
        parts.push(resultView(await quizApi.result(quiz.id), null));
      } catch { /* aucun résultat */ }
    } else if (quiz.state === 'closed') parts.push(el('div', { class: 'alert', role: 'status' }, 'Ce quiz est clos.'));
    card.replaceChildren(...parts);
    return;
  }

  const startedAt = Date.now();
  const readers: Array<{ exerciseId: string; read: () => StudentAnswer | null }> = [];
  const questions = quiz.items.map((it) => {
    const parts: HTMLElement[] = [el('div', { class: 'nx-exo-group-head' }, el('strong', {}, `Question ${it.position}`), el('span', { class: 'badge' }, `${TYPE_LABELS[it.type]} · ${it.points} pt${it.points > 1 ? 's' : ''}`)), el('p', {}, it.statement)];
    if (it.content.code && it.type !== 'code') {
      if (it.type === 'completer') {
        const [a, b] = splitBlank(it.content.code);
        parts.push(el('pre', { class: 'nx-code' }, a, el('mark', { class: 'nx-blank' }, '___'), b));
      } else parts.push(el('pre', { class: 'nx-code' }, it.content.code));
    }
    if (it.type === 'qcm' && it.content.choices) {
      const name = `q-${it.exerciseId}`;
      const choices = it.content.choices;
      const inputs = choices.map((c, k) => {
        const input = el('input', { type: 'radio', name, id: `${name}-${k}`, value: c.id, 'data-testid': 'quiz-choice' }) as HTMLInputElement;
        parts.push(el('label', { class: 'nx-choice', for: `${name}-${k}` }, input, el('span', {}, c.label)));
        return input;
      });
      readers.push({ exerciseId: it.exerciseId, read: () => { const k = inputs.findIndex((x) => x.checked); return k < 0 ? null : { choice_id: choices[k].id }; } });
    } else if (it.type === 'code') {
      const editor = codeEditor(`q-code-${it.exerciseId}`, it.content.code ?? '', 'Votre programme Python');
      parts.push(editor.root);
      readers.push({ exerciseId: it.exerciseId, read: () => (editor.area.value.trim() && editor.area.value !== (it.content.code ?? '') ? { text: editor.area.value } : null) });
    } else {
      const input = (it.type === 'sortie'
        ? el('textarea', { class: 'input nx-mono', rows: '3', spellcheck: 'false', 'data-testid': 'quiz-text', 'aria-label': `Réponse à la question ${it.position}` })
        : el('input', { class: 'input nx-mono', autocomplete: 'off', spellcheck: 'false', 'data-testid': 'quiz-text', 'aria-label': `Réponse à la question ${it.position}`, style: 'max-width: 320px' })) as HTMLInputElement;
      parts.push(input);
      readers.push({ exerciseId: it.exerciseId, read: () => (input.value.trim() ? { text: input.value } : null) });
    }
    const group = el('div', { class: 'nx-exo-group', 'data-testid': 'quiz-question' }, ...parts);
    // Aperçu enseignant ou administrateur : questions visibles, réponses désactivées.
    if (me.role !== 'student') for (const i of group.querySelectorAll('input, textarea')) (i as HTMLInputElement).disabled = true;
    return group;
  });

  const submit = el('button', { type: 'button', class: 'btn btn-primary', 'data-testid': 'quiz-submit' }, 'Rendre ma copie') as HTMLButtonElement;
  const confirmBox = el('div', { class: 'nx-confirm', hidden: '', 'data-testid': 'quiz-confirm' });
  const error = el('div', { class: 'alert', role: 'alert', hidden: '' });
  const result = el('div', { 'aria-live': 'polite' });
  const send = () => {
    submit.disabled = true;
    confirmBox.hidden = true;
    const answers = readers.flatMap((r) => { const a = r.read(); return a ? [{ exercise_id: r.exerciseId, answer: a }] : []; });
    const body = { submission_id: newSubmissionId(), answers, duration_ms: Date.now() - startedAt };
    quizApi.submit(quiz.id, body)
      .catch((err) => (err instanceof AccountApiError && err.status === 0 ? quizApi.submit(quiz.id, body) : Promise.reject(err)))
      .then((r) => {
        for (const q of questions) q.remove();
        submit.remove();
        info.textContent = `${r.submission.attemptNo} / ${quiz.maxAttempts} tentative${quiz.maxAttempts > 1 ? 's' : ''} utilisée${r.submission.attemptNo > 1 ? 's' : ''}.`;
        result.replaceChildren(resultView(r, quiz));
      })
      .catch((err) => { error.textContent = errText(err, 'Copie non envoyée. Réessayez.'); error.hidden = false; submit.disabled = false; });
  };
  submit.addEventListener('click', () => {
    error.hidden = true;
    const missing = readers.filter((r) => !r.read()).length;
    const yes = el('button', { type: 'button', class: 'btn btn-primary btn-small', 'data-testid': 'quiz-confirm-yes' }, 'Rendre la copie');
    const no = el('button', { type: 'button', class: 'btn btn-secondary btn-small' }, 'Continuer');
    yes.addEventListener('click', send);
    no.addEventListener('click', () => { confirmBox.hidden = true; });
    confirmBox.replaceChildren(
      el('p', {}, missing ? `${missing} question${missing > 1 ? 's' : ''} sans réponse (0 point). Rendre quand même ?` : 'Rendre votre copie ? Elle sera corrigée immédiatement.'),
      el('div', { class: 'nx-row nx-gap' }, yes, no));
    confirmBox.hidden = false;
  });
  card.replaceChildren(head, info, ...questions, error, confirmBox,
    me.role === 'student' ? el('div', { class: 'nx-row nx-gap' }, submit) : el('p', { class: 'muted' }, 'Aperçu : seuls les étudiants rendent une copie.'),
    result);
}

async function route(main: HTMLElement, me: Me): Promise<void> {
  const id = new URLSearchParams(window.location.search).get('id');
  return id ? renderQuiz(main, me, id) : renderList(main, me);
}

async function start(): Promise<void> {
  const g = await gate(EVALUATIONS_PATH);
  if (g.state === 'redirecting') return;
  if (g.state === 'forbidden') return renderForbidden(EVALUATIONS_PATH, g.me);
  const me = g.me!;
  const main = mountFrame(EVALUATIONS_PATH, me);
  window.addEventListener('popstate', () => void route(main, me));
  await route(main, me);
}

void start();
