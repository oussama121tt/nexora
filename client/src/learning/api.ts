// EX.1 — appels de l'espace Exercices (étudiant). La correction est faite par le serveur : le client n'envoie
// que la réponse brute, jamais « juste » ou « faux ».
import { request } from '../auth/accountApi.js';

export type ExerciseType = 'qcm' | 'sortie' | 'completer' | 'code';
export type ExerciseStatus = 'todo' | 'success' | 'retry';
export type KtStatus = 'updated' | 'not_counted' | 'not_tracked' | 'unavailable';

export interface CompetencySummary {
  id: string;
  name: string;
  group: string | null;
  kt: boolean;
  /** Maîtrise estimée par simpleKT (null : non évaluée ou service indisponible). */
  mastery: number | null;
  /** Premières réponses de l'étudiant sur cette compétence (statistique de réussite). */
  answered: number;
  correct: number;
}

export interface ExerciseListItem {
  id: string;
  code: string;
  subject: { id: string; name: string };
  type: ExerciseType;
  difficulty: number;
  statement: string;
  competencyIds: string[];
  status: ExerciseStatus;
  attempts: number;
}

export interface ExerciseList {
  kt: 'ok' | 'unavailable' | 'not_tracked';
  competencies: CompetencySummary[];
  exercises: ExerciseListItem[];
  /** REC.1 — exercices conseillés, chacun avec sa justification (étudiant seulement). */
  recommendations?: Array<{ exerciseId: string; statement: string; score: number; competency: string; reason: string }>;
}

export interface ExerciseDetail {
  id: string;
  code: string;
  subject: { id: string; name: string };
  type: ExerciseType;
  difficulty: number;
  statement: string;
  /** VERIF.1 — choix à identifiants stables, déjà mélangés pour l'étudiant. */
  content: { code: string | null; choices: QcmChoice[] | null };
  hints: string[];
  competencies: Array<{ id: string; name: string; group: string | null; kt: boolean }>;
  attempts: Array<{ attemptNo: number; correct: boolean; countedForKt: boolean; createdAt: string }>;
  solved: boolean;
  explanation: string | null;
  autoGraded: boolean;
  /** DROITS : titre du quiz en cours qui contient cette question (indices, solution et explication retenus). */
  heldForQuiz?: string | null;
}

/** VERIF.1 — un choix de QCM : identifiant stable et libellé. */
export interface QcmChoice { id: string; label: string }

/** QCM : identifiant du choix (jamais sa position affichée). */
export type StudentAnswer = { choice_id: string } | { text: string };

export type Feedback =
  | { kind: 'qcm' }
  | { kind: 'sortie'; firstDifferentLine: number | null }
  | { kind: 'completer' }
  | {
      kind: 'code';
      passed: number;
      total: number;
      error: string | null;
      timedOut: boolean;
      firstFailure: { call: string; expected: string; got: string | null; error: string | null } | null;
      output: string;
    };

export interface AttemptResult {
  created: boolean;
  correct: boolean;
  attemptNo: number;
  countedForKt: boolean;
  feedback: Feedback;
  explanation: string | null;
  kt: { status: KtStatus; competencies: Array<{ id: string; name: string; before: number | null; after: number | null }> };
}

export interface Solution {
  solution: { choice_id?: string; label?: string; accepted?: string[] };
  explanation: string;
}

export function newSubmissionId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Repli (navigateurs anciens) : UUID v4 à partir de Math.random.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export const exercisesApi = {
  list: (subjectId?: string) => request<ExerciseList>('GET', subjectId ? `/api/exercises?subject=${encodeURIComponent(subjectId)}` : '/api/exercises'),
  get: (id: string) => request<ExerciseDetail>('GET', `/api/exercises/${encodeURIComponent(id)}`),
  submit: (id: string, body: { submission_id: string; answer: StudentAnswer; hints_used: number; duration_ms: number }) =>
    request<AttemptResult>('POST', `/api/exercises/${encodeURIComponent(id)}/attempts`, body),
  solution: (id: string) => request<Solution>('POST', `/api/exercises/${encodeURIComponent(id)}/solution`, {}),
};
