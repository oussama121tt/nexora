// EX.3 — appels des quiz (étudiant et enseignant).
import { request } from '../auth/accountApi.js';
import type { ExerciseType, Feedback, KtStatus, QcmChoice, StudentAnswer } from './api.js';

export type QuizState = 'upcoming' | 'open' | 'closed';

export interface QuizListItem {
  id: string;
  title: string;
  subject: { id: string; name: string };
  instructions: string | null;
  state: QuizState;
  opensAt: string | null;
  closesAt: string | null;
  maxAttempts: number;
  itemCount: number;
  totalPoints: number;
  submissions: Array<{ attemptNo: number; score: number; maxScore: number; submittedAt: string }>;
}

export interface QuizDetail {
  id: string;
  title: string;
  subject: { id: string; name: string };
  instructions: string | null;
  state: QuizState;
  opensAt: string | null;
  closesAt: string | null;
  maxAttempts: number;
  attemptsUsed: number;
  canAnswer: boolean;
  showSolutions: boolean;
  /** AGENTS — aide de la tutrice pendant ce quiz (règle de l'enseignant). */
  tutorHelp?: TutorHelp;
  items: Array<{ exerciseId: string; position: number; points: number; type: ExerciseType; statement: string; content: { code: string | null; choices: QcmChoice[] | null } }>;
}

export interface QuizResult {
  created: boolean;
  submission: { id: string; attemptNo: number; score: number; maxScore: number; correctCount: number; itemCount: number; submittedAt: string };
  items: Array<{ exerciseId: string; position: number; points: number; answered: boolean; correct: boolean; earned: number; feedback: Feedback | null; solution: { choice_id?: string; label?: string; accepted?: string[] } | null; explanation: string | null }>;
  kt: { status: KtStatus; competencies: Array<{ id: string; name: string; before: number | null; after: number | null }> };
}

export interface TeacherQuizItem {
  id: string;
  title: string;
  status: 'draft' | 'published' | 'closed';
  state: 'draft' | QuizState;
  opensAt: string | null;
  closesAt: string | null;
  maxAttempts: number;
  itemCount: number;
  totalPoints: number;
  submissions: number;
  students: number;
  averageRatio: number | null;
}

export interface TeacherQuizDetail {
  id: string;
  subject_id: string;
  title: string;
  instructions: string | null;
  status: string;
  opens_at: string | null;
  closes_at: string | null;
  max_attempts: number;
  show_solutions: boolean;
  tutor_help?: TutorHelp;
  submissions: number;
  itemsLocked: boolean;
  items: Array<{ exercise_id: string; position: number; points: number; statement: string; type: string; status: string }>;
}

export interface QuizBody {
  title: string;
  instructions: string | null;
  opens_at: string | null;
  closes_at: string | null;
  max_attempts: number;
  show_solutions: boolean;
  tutor_help: TutorHelp;
  items: Array<{ exercise_id: string; points: number }>;
}

export interface QuizResults {
  quiz: { id: string; title: string; status: string; state: string };
  students: Array<{ name: string; attempts: number; best: number | null; last: number | null; maxScore: number | null; lastAt: string | null }>;
  items: Array<{ exerciseId: string; position: number; points: number; statement: string; type: string; answered: number; correct: number; successRate: number | null; frequentWrongAnswers: Array<{ answer: string; count: number }> }>;
  competencies: Array<{ name: string; answered: number; correct: number; successRate: number | null }>;
}

const q = encodeURIComponent;
export const quizApi = {
  list: () => request<QuizListItem[]>('GET', '/api/assessments'),
  get: (id: string) => request<QuizDetail>('GET', `/api/assessments/${q(id)}`),
  submit: (id: string, body: { submission_id: string; answers: Array<{ exercise_id: string; answer: StudentAnswer }>; duration_ms: number }) =>
    request<QuizResult>('POST', `/api/assessments/${q(id)}/submissions`, body),
  result: (id: string) => request<QuizResult>('GET', `/api/assessments/${q(id)}/result`),
  teacherList: (subjectId: string) => request<TeacherQuizItem[]>('GET', `/api/teacher/assessments?subject=${q(subjectId)}`),
  teacherGet: (id: string) => request<TeacherQuizDetail>('GET', `/api/teacher/assessments/${q(id)}`),
  create: (subjectId: string, body: QuizBody) => request<{ id: string }>('POST', '/api/teacher/assessments', { subject_id: subjectId, ...body }),
  update: (id: string, body: QuizBody) => request('PATCH', `/api/teacher/assessments/${q(id)}`, body),
  publish: (id: string) => request('POST', `/api/teacher/assessments/${q(id)}/publish`, {}),
  close: (id: string) => request('POST', `/api/teacher/assessments/${q(id)}/close`, {}),
  results: (id: string) => request<QuizResults>('GET', `/api/teacher/assessments/${q(id)}/results`),
};

/** Note lisible : « 7 / 10 » (décimales seulement si nécessaires). */
export function scoreText(score: number, max: number): string {
  const f = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));
  return `${f(score)} / ${f(max)}`;
}

export const QUIZ_STATE_LABELS: Record<string, string> = { draft: 'Brouillon', upcoming: 'À venir', open: 'Ouvert', closed: 'Clos' };

/** Valeur d'un champ datetime-local → ISO avec fuseau (ou null si vide). */
export function localToIso(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO → valeur d'un champ datetime-local (heure locale). */
export function isoToLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** AGENTS — règle de l'enseignant pour la tutrice pendant un quiz. */
export type TutorHelp = 'explications' | 'aucune' | 'libre';
export const TUTOR_HELP_LABELS: Record<TutorHelp, string> = {
  explications: 'Explications du cours seulement (elle refuse les questions du quiz)',
  aucune: 'Aucune aide sur la matière du quiz',
  libre: 'Aide libre',
};
export function tutorHelpText(h: TutorHelp | undefined): string | null {
  if (!h || h === 'libre') return null;
  return h === 'aucune'
    ? 'Pendant ce quiz, la tutrice ne répond pas aux questions sur cette matière.'
    : 'Pendant ce quiz, la tutrice peut expliquer les notions du cours, mais ne répond pas aux questions du quiz.';
}
