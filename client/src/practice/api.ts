// ENTRAÎNEMENT — appels de la page /entrainement (cours privés et tests d'entraînement).
import { AccountApiError, request } from '../auth/accountApi.js';
import type { UploadReport } from '../courses/api.js';

export interface PracticeConfig { available: boolean; reason: string | null; model: string | null; codeExercises: boolean; waiting: number; maxMb: number }
export interface PracticeDocument {
  id: string; title: string; kind: string; status: string; subject: { id: string; name: string }; units: number; emptyUnits: string[];
  ocrUnits: Array<{ ref: string; confidence: number }>; chunks: number; pendingEmbeddings: number; updatedAt: string; sizeBytes: number;
}
/** Cours d'une matière de l'étudiant (enseignant ou dossier de cours), utilisable pour un test. */
export interface CourseDocumentRef { id: string; title: string; kind: string; subject: { id: string; name: string }; chunks: number }
export type QuestionType = 'qcm' | 'completer' | 'code';
export type TestStatus = 'generating' | 'ready' | 'failed' | 'submitted';
export interface PracticeTestSummary {
  id: string; documentId: string | null; documentTitle: string; kind: 'qcm' | 'exercices'; questionType: QuestionType | null; count: number;
  difficulty: 1 | 2 | 3; status: TestStatus; error: string | null; score: number | null; questions: number | null; createdAt: string; submittedAt: string | null;
}
export interface CodeFeedback { kind: 'code'; passed: number; total: number; error: string | null; timedOut: boolean; firstFailure: { call: string; expected: string; got: string | null; error: string | null } | null }
export interface PracticeQuestion {
  id: string; position: number; type: QuestionType; statement: string; choices: Array<{ id: string; label: string }> | null; code: string | null;
  hints?: string[]; sourceRef: string | null;
  // Après la copie seulement :
  given?: string | null; correct?: boolean; expected?: string; explanation?: string; feedback?: CodeFeedback | { kind: string } | null; sourceExcerpt?: string | null;
}
export interface PracticeTest extends Omit<PracticeTestSummary, 'questions'> {
  generation: { model: string | null; accepted: number | null; asked: number; rejected: number; competencies: string[]; python: boolean | null; ms?: number | null };
  /** Questions écartées par les contrôles du serveur, avec la raison de chaque essai. */
  rejected?: Array<{ ref: string; reasons: string[] }>;
  focus: number; previousTestId: string | null;
  suggestion?: { difficulty: 1 | 2 | 3; focus: number; reason: string } | null;
  questions: PracticeQuestion[];
}
export type PracticeAnswer = { choice_id: string } | { text: string };

export const practiceApi = {
  config: () => request<PracticeConfig>('GET', '/api/practice/config'),
  documents: () => request<PracticeDocument[]>('GET', '/api/practice/documents'),
  courseDocuments: () => request<CourseDocumentRef[]>('GET', '/api/practice/course-documents'),
  removeDocument: (id: string) => request<{ id: string }>('DELETE', `/api/practice/documents/${encodeURIComponent(id)}`),
  tests: () => request<PracticeTestSummary[]>('GET', '/api/practice/tests'),
  test: (id: string) => request<PracticeTest>('GET', `/api/practice/tests/${encodeURIComponent(id)}`),
  create: (body: { document_id: string; kind: 'qcm' | 'exercices'; count: number; difficulty: 1 | 2 | 3; previous_test_id?: string }) =>
    request<{ id: string; questionType: QuestionType; python: boolean; competencies: string[]; focus: number; waiting: number }>('POST', '/api/practice/tests', body),
  submit: (id: string, answers: Array<{ question_id: string; answer: PracticeAnswer }>) =>
    request<{ score: number; total: number }>('POST', `/api/practice/tests/${encodeURIComponent(id)}/submit`, { answers }),
  async upload(subjectId: string, file: File): Promise<{ report: UploadReport; embedding: boolean }> {
    const form = new FormData();
    form.append('file', file, file.name);
    let res: Response;
    try {
      res = await fetch(`/api/practice/documents?subject=${encodeURIComponent(subjectId)}`, { method: 'POST', body: form });
    } catch {
      throw new AccountApiError(0, undefined, 'Connexion impossible. Vérifiez le réseau.');
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; report?: UploadReport; embedding?: boolean };
    if (!res.ok) throw new AccountApiError(res.status, body.code, body.error ?? `Dépôt refusé (erreur ${res.status}).`);
    return body as { report: UploadReport; embedding: boolean };
  },
};
