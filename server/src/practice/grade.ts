// ENTRAÎNEMENT — correction d'une copie par le SERVEUR (mêmes fonctions que les exercices : QCM par identifiant de
// choix, réponse courte normalisée, code exécuté dans l'exécuteur isolé). Une question sans réponse est fausse.
// Aucun effet sur simpleKT ni sur les notes : l'entraînement personnel n'est pas une évaluation officielle.
import type { CodeExecutor } from '../learning/codeRunner.js';
import { grade, gradeCodeResult, solutionFor, type Feedback, type StudentAnswer } from '../learning/grading.js';
import type { ExerciseAnswer } from '../learning/exerciseSchema.js';
import { flat } from './generate.js';

export interface PracticeQuestionRow {
  id: string; position: number; type: 'qcm' | 'completer' | 'code'; statement: string;
  content: { choices?: string[]; choice_ids?: string[]; code?: string; function_name?: string; hints?: string[]; title?: string; reference?: string };
  answer: ExerciseAnswer; explanation: string; source_chunk_id: string | null; source_ref: string | null; source_excerpt: string | null;
  student_answer: Record<string, unknown> | null; correct: boolean | null; feedback: Feedback | null;
}

export interface Graded { questionId: string; correct: boolean; stored: Record<string, unknown> | null; feedback: Feedback | null }

export async function gradeQuestion(q: PracticeQuestionRow, given: StudentAnswer | null, runner: CodeExecutor | null): Promise<Graded> {
  if (!given) return { questionId: q.id, correct: false, stored: null, feedback: null };
  if (q.type === 'code') {
    if (!runner) throw new Error('exécuteur Python indisponible : correction du code impossible');
    if (!('text' in given) || given.text.trim() === '' || !('function' in q.answer)) return { questionId: q.id, correct: false, stored: 'text' in given ? { text: given.text } : null, feedback: null };
    const run = await runner.run({ source: given.text, functionName: q.answer.function, tests: q.answer.tests });
    if (run.unavailable) throw new Error('exécuteur Python indisponible : correction du code impossible');
    const g = gradeCodeResult(q.answer, given, run);
    return g.ok ? { questionId: q.id, correct: g.correct, stored: g.stored as Record<string, unknown>, feedback: g.feedback } : { questionId: q.id, correct: false, stored: { text: given.text }, feedback: null };
  }
  // Réponse courte d'entraînement : majuscules, accents et ponctuation ignorés (« Jointure » = « jointure »),
  // contrairement aux trous de code des exercices, où la casse compte.
  if (q.type === 'completer') {
    if (!('text' in given) || !('accepted' in q.answer) || flat(given.text) === '') return { questionId: q.id, correct: false, stored: 'text' in given ? { text: given.text } : null, feedback: null };
    const correct = q.answer.accepted.some((a) => flat(a) === flat(given.text));
    return { questionId: q.id, correct, stored: { text: given.text }, feedback: { kind: 'completer' } };
  }
  const g = grade(q.type, q.answer, given, { choices: q.content.choices, choice_ids: q.content.choice_ids, exerciseId: q.id });
  if (!g.ok) return { questionId: q.id, correct: false, stored: null, feedback: null };
  return { questionId: q.id, correct: g.correct, stored: g.stored as Record<string, unknown>, feedback: g.feedback };
}

/** Bonne réponse à montrer APRÈS la copie (QCM : libellé ; réponse courte : première forme acceptée ; code : solution). */
export function correctAnswerText(q: PracticeQuestionRow): string {
  if (q.type === 'code') return q.content.reference ?? '';
  const s = solutionFor(q.type, q.answer, { choices: q.content.choices, choice_ids: q.content.choice_ids, exerciseId: q.id });
  return s.label ?? s.accepted?.[0] ?? '';
}

/** Réponse de l'étudiant, lisible. */
export function givenText(q: PracticeQuestionRow): string | null {
  const a = q.student_answer;
  if (!a) return null;
  if (q.type === 'qcm') return typeof a.label === 'string' ? a.label : null;
  return typeof a.text === 'string' ? a.text : null;
}

/**
 * Agent de personnalisation : proposition pour le test suivant, par règles.
 * ≥ 80 % de bonnes réponses → niveau au-dessus ; ≤ 40 % → niveau en dessous ; les passages des questions ratées
 * sont repris en priorité (focus).
 */
export function nextTestSuggestion(score: number, count: number, difficulty: 1 | 2 | 3, wrongSources: string[]): { difficulty: 1 | 2 | 3; focus: number; reason: string } {
  const ratio = count ? score / count : 0;
  let d = difficulty;
  let reason: string;
  if (ratio >= 0.8 && difficulty < 3) { d = (difficulty + 1) as 1 | 2 | 3; reason = `${score}/${count} : vous pouvez passer au niveau au-dessus.`; }
  else if (ratio <= 0.4 && difficulty > 1) { d = (difficulty - 1) as 1 | 2 | 3; reason = `${score}/${count} : reprenez au niveau en dessous pour consolider.`; }
  else reason = `${score}/${count} : même niveau${wrongSources.length ? ', en reprenant les passages des questions ratées' : ''}.`;
  return { difficulty: d, focus: wrongSources.length, reason };
}
