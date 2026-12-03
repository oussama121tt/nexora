// EX.2 — appels de la banque d'exercices (enseignant, administrateur).
import { request } from '../auth/accountApi.js';
import type { ExerciseType } from './api.js';

export type ExerciseStatusT = 'draft' | 'published' | 'archived';

export interface TeacherCompetency {
  id: string;
  code: string;
  name: string;
  group: string | null;
  description?: string | null;
  kt: boolean;
  archived: boolean;
  exercises: number;
}

export interface BankItem {
  id: string;
  code: string;
  type: ExerciseType;
  difficulty: number;
  statement: string;
  status: ExerciseStatusT;
  origin: 'content' | 'teacher' | 'ai';
  version: number;
  updatedAt: string;
  competencies: Array<{ id: string; name: string }>;
  attempts: number;
  firstAnswers: number;
  firstCorrect: number;
}

/** Corps envoyé pour créer ou modifier un exercice (forme « rédaction »). */
export interface AuthoringPayload {
  type: ExerciseType;
  difficulty: 1 | 2 | 3;
  statement: string;
  code?: string | null;
  choices?: string[];
  correct_index?: number;
  accepted?: string[];
  function_name?: string;
  tests?: Array<{ inputs: unknown[]; output: unknown }>;
  hints: string[];
  explanation: string;
  competency_ids: string[];
}

export interface TeacherExercise extends AuthoringPayload {
  id: string;
  code_id?: string;
  subject_id: string;
  status: ExerciseStatusT;
  origin: string;
  version: number;
  author: string | null;
  /** AGENTS — exercice proposé par l'IA : solution de référence (code) et provenance. */
  referenceSolution?: string | null;
  generation?: { model?: string; promptVersion?: string; tries?: number; verification?: { testsPassed?: number; total?: number; starterFails?: boolean; executed?: boolean; note?: string } } | null;
}

export interface ExerciseStats {
  attempts: number;
  students: number;
  firstAnswers: number;
  firstCorrect: number;
  firstSuccessRate: number | null;
  solvedBy: number;
  averageHints: number | null;
  medianDurationMs: number | null;
  frequentWrongAnswers: Array<{ answer: string; count: number }>;
}

const q = encodeURIComponent;
export const teacherApi = {
  competencies: (subjectId: string) => request<TeacherCompetency[]>('GET', `/api/teacher/competencies?subject=${q(subjectId)}`),
  createCompetency: (subjectId: string, name: string, group: string | null) =>
    request<TeacherCompetency>('POST', '/api/teacher/competencies', { subject_id: subjectId, name, group_name: group }),
  updateCompetency: (id: string, patch: { name?: string; group_name?: string | null; archived?: boolean }) =>
    request('PATCH', `/api/teacher/competencies/${q(id)}`, patch),
  exercises: (subjectId: string) => request<BankItem[]>('GET', `/api/teacher/exercises?subject=${q(subjectId)}`),
  exercise: (id: string) => request<TeacherExercise>('GET', `/api/teacher/exercises/${q(id)}`),
  create: (subjectId: string, body: AuthoringPayload) => request<{ id: string }>('POST', '/api/teacher/exercises', { subject_id: subjectId, ...body }),
  update: (id: string, body: AuthoringPayload) => request<{ id: string; version: number; attempts: number }>('PATCH', `/api/teacher/exercises/${q(id)}`, body),
  setStatus: (id: string, action: 'publish' | 'archive' | 'draft') => request('POST', `/api/teacher/exercises/${q(id)}/${action}`, {}),
  stats: (id: string) => request<ExerciseStats>('GET', `/api/teacher/exercises/${q(id)}/stats`),
};
