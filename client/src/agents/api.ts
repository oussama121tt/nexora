// AGENTS — signaux de l'agent de suivi (enseignant) et synthèse de la semaine (étudiant).
import { request } from '../auth/accountApi.js';

export interface StudentAlert {
  id: string; rule: 'echecs-repetes' | 'baisse-resultats' | 'inactivite'; ruleLabel: string; reason: string;
  status: 'open' | 'seen' | 'resolved'; resolution: string | null; createdAt: string; seenAt: string | null; resolvedAt: string | null;
  student: string; competency: string | null;
}
export interface AlertList {
  rules: { labels: Record<string, string>; parameters: { echecsRepetes: { consecutive: number }; baisse: { window: number; drop: number }; inactivite: { days: number } } };
  alerts: StudentAlert[];
}
export interface AgentRun { agent: string; done: number; errors: number; lastRun: string | null; lastError: string | null }
export interface Synthesis {
  days: number; answers: number; firstAnswers: number; firstCorrect: number; activeDays: number;
  toReview: Array<{ competency: string; subject: string; reason: string }>; inactiveSubjects: string[];
}

export const agentsApi = {
  alerts: (subjectId: string, status: 'active' | 'resolved' = 'active') => request<AlertList>('GET', `/api/teacher/alerts?subject=${encodeURIComponent(subjectId)}&status=${status}`),
  seen: (id: string) => request<{ id: string }>('POST', `/api/teacher/alerts/${encodeURIComponent(id)}/seen`, {}),
  resolve: (id: string, note?: string) => request<{ id: string }>('POST', `/api/teacher/alerts/${encodeURIComponent(id)}/resolve`, note ? { note } : {}),
  runs: () => request<AgentRun[]>('GET', '/api/teacher/agents'),
  synthesis: () => request<Synthesis>('GET', '/api/me/synthesis'),
};

export interface Explanation {
  source: 'ia' | 'regles'; model: string | null; text: string; notice?: string | null; cached?: boolean;
  diagnosis: { category: string; competencies: string[] };
}
export const explainApi = {
  explain: (submissionId: string) => request<Explanation>('POST', `/api/attempts/${encodeURIComponent(submissionId)}/explanation`, {}),
};

export interface AiContentJob {
  id: string; subjectId: string; competencyId: string; competencyName: string; kind: 'qcm' | 'code'; level: number; levelLabel: string;
  count: number; quiz: boolean; status: 'queued' | 'running' | 'done' | 'failed'; processed: number; accepted: string[];
  rejected: Array<{ reasons: string[] }>; quizId: string | null; error: string | null; model: string;
}
export const aiContentApi = {
  config: () => request<{ available: boolean; model: string | null; reason: string | null; codeVerification: boolean }>('GET', '/api/teacher/ai-content/config'),
  generate: (b: { subject_id: string; competency_id: string; level: 1 | 2 | 3; kind: 'qcm' | 'code'; count: number; quiz: boolean }) => request<AiContentJob>('POST', '/api/teacher/ai-content/generate', b),
  jobs: (subjectId: string) => request<AiContentJob[]>('GET', `/api/teacher/ai-content/jobs?subject=${encodeURIComponent(subjectId)}`),
};
