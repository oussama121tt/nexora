// EX.1 — correction déterministe des exercices, sur le serveur (jamais dans le navigateur), sans LLM.
// Fonctions pures : même réponse → même résultat. Voir docs/EXERCICES.md, section Correction.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { ExerciseAnswer, ExerciseType } from './exerciseSchema.js';
import type { CodeRunResult } from './codeRunner.js';

export const MAX_ANSWER_CHARS = 10_000;

/**
 * Réponse envoyée par l'étudiant, selon le type. QCM : l'IDENTIFIANT STABLE du choix (VERIF.1), jamais sa position
 * affichée ; l'ancienne forme { choice: position } est refusée pour un QCM.
 */
export const studentAnswerSchema = z.union([
  z.object({ choice_id: z.string().regex(/^[A-Za-z0-9_-]{1,32}$/) }).strict(),
  z.object({ choice: z.number().int().min(0).max(5) }).strict(),
  z.object({ text: z.string().max(MAX_ANSWER_CHARS) }).strict(),
]);
export type StudentAnswer = z.infer<typeof studentAnswerSchema>;

export type Feedback =
  | { kind: 'qcm'; expectedChoice?: number }
  | { kind: 'sortie'; firstDifferentLine: number | null }
  | { kind: 'completer' }
  | {
      kind: 'code';
      passed: number;
      total: number;
      /** Erreur globale (syntaxe, fonction absente, délai dépassé), sinon null. */
      error: string | null;
      timedOut: boolean;
      /** Premier test échoué, pour aider l'étudiant (les autres tests restent cachés). */
      firstFailure: { call: string; expected: string; got: string | null; error: string | null } | null;
      output: string;
    };

export type GradeOutcome =
  | { ok: true; correct: boolean; score: number; feedback: Feedback; stored: unknown }
  | { ok: false; reason: 'empty' | 'wrong_shape' | 'unsupported_type' | 'stale' };

/** Sortie de programme comparable : fins de ligne unifiées, espaces de fin de ligne et lignes vides finales ignorés. */
export function normalizeOutput(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, ''));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.join('\n');
}

/** Valeur d'un trou : espaces de début et de fin ignorés (les écritures équivalentes sont listées par l'enseignant). */
export function normalizeBlank(text: string): string {
  return text.trim();
}

/** Première ligne (numérotée à partir de 1) où la réponse diffère de la sortie attendue ; null si identiques. */
export function firstDifferentLine(given: string, expected: string): number | null {
  const a = normalizeOutput(given).split('\n');
  const b = normalizeOutput(expected).split('\n');
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i + 1;
  return null;
}

/**
 * Ordre d'affichage des choix d'un QCM, propre à chaque étudiant et stable pour un exercice : les fichiers de
 * contenu placent souvent la bonne réponse en premier, l'ordre d'origine ne doit donc jamais être montré.
 * order[displayed] = indice d'origine.
 */
export function choiceOrder(count: number, seed: string): number[] {
  const digest = createHash('sha256').update(seed).digest();
  let state = digest.readUInt32LE(0) || 1;
  const next = () => {
    // mulberry32 : générateur déterministe, suffisant pour mélanger quelques choix.
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/** Identifiants des choix d'un QCM (anciens contenus sans identifiants : dérivés du rang, comme la migration 011). */
export function choiceIdsOf(content: { choices?: string[]; choice_ids?: string[] }, exerciseId = ''): string[] {
  const n = content.choices?.length ?? 0;
  if (content.choice_ids && content.choice_ids.length === n) return content.choice_ids;
  return Array.from({ length: n }, (_, i) => createHash('md5').update(`${exerciseId}:${i}`).digest('hex').slice(0, 12));
}

/** Choix affichés à un étudiant : { id, label } dans SON ordre (mélange stable par étudiant). */
export function qcmView(content: { choices?: string[]; choice_ids?: string[] }, seed: string, exerciseId = ''): Array<{ id: string; label: string }> {
  const labels = content.choices ?? [];
  const ids = choiceIdsOf(content, exerciseId);
  return choiceOrder(labels.length, seed).map((i) => ({ id: ids[i], label: labels[i] }));
}

/**
 * Identifiants des choix après une modification par l'enseignant : un choix au libellé inchangé garde son
 * identifiant ; un choix nouveau ou modifié en reçoit un nouveau.
 */
export function assignChoiceIds(choices: string[], previous?: { choices?: string[]; choice_ids?: string[] }): string[] {
  const prevLabels = previous?.choices ?? [];
  const prevIds = previous?.choice_ids ?? [];
  const used = new Set<string>();
  return choices.map((label) => {
    const k = prevLabels.findIndex((l, i) => l === label && prevIds[i] && !used.has(prevIds[i]));
    const id = k >= 0 ? prevIds[k] : createHash('md5').update(`${label}:${Math.random()}:${Date.now()}`).digest('hex').slice(0, 12);
    used.add(id);
    return id;
  });
}

export interface GradeContext { choices?: string[]; choice_ids?: string[]; exerciseId?: string }

/**
 * Corrige une réponse. QCM : par identifiant stable (ctx = contenu de la version actuelle) ; identifiant inconnu =
 * exercice modifié depuis l'affichage (« stale »), jamais une correction au hasard.
 * Une réponse vide ou de mauvaise forme n'est pas une tentative (ok: false, aucune écriture).
 */
export function grade(type: ExerciseType, answer: ExerciseAnswer, given: StudentAnswer, ctx: GradeContext = {}): GradeOutcome {
  switch (type) {
    case 'qcm': {
      if (!('choice_id' in given) || !('correct_index' in answer)) return { ok: false, reason: 'wrong_shape' };
      const ids = choiceIdsOf(ctx, ctx.exerciseId);
      const k = ids.indexOf(given.choice_id);
      if (k < 0) return { ok: false, reason: 'stale' };
      const correctId = answer.correct_id ?? ids[answer.correct_index];
      const correct = given.choice_id === correctId;
      return { ok: true, correct, score: correct ? 1 : 0, feedback: { kind: 'qcm' }, stored: { choice_id: given.choice_id, original: k, label: ctx.choices?.[k] ?? null } };
    }
    case 'sortie': {
      if (!('text' in given) || !('accepted' in answer)) return { ok: false, reason: 'wrong_shape' };
      if (given.text.trim() === '') return { ok: false, reason: 'empty' };
      const value = normalizeOutput(given.text);
      const correct = answer.accepted.some((a) => normalizeOutput(a) === value);
      const line = correct ? null : firstDifferentLine(given.text, answer.accepted[0]);
      return { ok: true, correct, score: correct ? 1 : 0, feedback: { kind: 'sortie', firstDifferentLine: line }, stored: { text: given.text } };
    }
    case 'completer': {
      if (!('text' in given) || !('accepted' in answer)) return { ok: false, reason: 'wrong_shape' };
      const value = normalizeBlank(given.text);
      if (value === '') return { ok: false, reason: 'empty' };
      const correct = answer.accepted.some((a) => normalizeBlank(a) === value);
      return { ok: true, correct, score: correct ? 1 : 0, feedback: { kind: 'completer' }, stored: { text: given.text } };
    }
    case 'code':
      // Exige une exécution : voir gradeCodeResult (le résultat vient de l'exécuteur isolé, codeRunner.ts).
      return { ok: false, reason: 'unsupported_type' };
  }
}

/** Représentation courte d'une valeur JSON à la façon de Python (None, True, False). */
export function pyRepr(v: unknown): string {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'string') return `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  if (typeof v === 'object') return `{${Object.entries(v as Record<string, unknown>).map(([k, x]) => `${pyRepr(k)}: ${pyRepr(x)}`).join(', ')}}`;
  return String(v);
}

/**
 * Correction d'un exercice de programmation à partir du résultat de l'exécution (fonction pure).
 * Juste seulement si TOUS les tests passent ; le score est la part des tests réussis.
 */
export function gradeCodeResult(answer: ExerciseAnswer, given: StudentAnswer, run: CodeRunResult): GradeOutcome {
  if (!('text' in given) || !('function' in answer)) return { ok: false, reason: 'wrong_shape' };
  if (given.text.trim() === '') return { ok: false, reason: 'empty' };
  const total = answer.tests.length;
  const passed = run.tests.filter((t) => t.ok).length;
  const correct = run.defined && !run.error && total > 0 && passed === total;
  const k = run.tests.findIndex((t) => !t.ok);
  const firstFailure = k >= 0 && answer.tests[k]
    ? {
        call: `${answer.function}(${answer.tests[k].inputs.map(pyRepr).join(', ')})`,
        expected: pyRepr(answer.tests[k].output),
        got: run.tests[k].got ?? null,
        error: run.tests[k].error ?? null,
      }
    : null;
  const feedback: Feedback = { kind: 'code', passed, total, error: run.error, timedOut: run.timedOut, firstFailure, output: run.output.slice(0, 1000) };
  return { ok: true, correct, score: total ? Math.round((passed / total) * 10000) / 10000 : 0, feedback, stored: { text: given.text, feedback } };
}

/** Solution montrée après « Voir la solution » : identifiant stable de la bonne réponse (QCM). */
export function solutionFor(type: ExerciseType, answer: ExerciseAnswer, ctx: GradeContext = {}): { choice_id?: string; label?: string; accepted?: string[] } {
  if (type === 'qcm' && 'correct_index' in answer) {
    const ids = choiceIdsOf(ctx, ctx.exerciseId);
    const id = answer.correct_id ?? ids[answer.correct_index];
    const k = ids.indexOf(id);
    return { choice_id: id, ...(k >= 0 && ctx.choices?.[k] !== undefined ? { label: ctx.choices[k] } : {}) };
  }
  if ('accepted' in answer) return { accepted: answer.accepted };
  return {};
}
