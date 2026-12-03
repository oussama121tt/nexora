// DEFI.1 — appels des défis (étudiant et enseignant). La correction et les points sont décidés par le serveur.
import { request } from '../auth/accountApi.js';
import type { AttemptResult, StudentAnswer } from '../learning/api.js';

export type ChallengeStatus = 'proposed' | 'published' | 'rejected' | 'archived';

export interface Badge { code: string; label: string; description: string; awardedAt: string | null }
export interface Rewards { xp: number; solved: number; badges: Badge[] }

export interface ChallengeListItem {
  id: string; title: string; level: number; levelLabel: string; xp: number;
  subject: { id: string; name: string };
  competency: { id: string; name: string; group: string | null };
  solved: boolean; attempts: number; publishedAt: string | null;
}

export interface ChallengeList { rewards: Rewards | null; challenges: ChallengeListItem[] }

export interface ChallengeDetail {
  id: string; title: string; level: number; levelLabel: string; xp: number;
  subject: { id: string; name: string };
  competency: { id: string; name: string; group: string | null };
  statement: string; starter: string; hints: string[];
  attempts: Array<{ attemptNo: number; correct: boolean; createdAt: string }>;
  solved: boolean; solve: { xp: number; attemptNo: number } | null;
  referenceSolution: string | null; explanation: string | null;
  autoGraded: boolean; canAnswer: boolean;
}

export interface Reward { awarded: boolean; xp: number; totalXp: number; newBadges: Array<{ code: string; label: string }> }
export interface ChallengeAttemptResult extends AttemptResult { reward: Reward | null; referenceSolution: string | null }

export interface LeaderboardEntry { rank: number; name: string; xp: number; solved: number; me: boolean }
export interface Leaderboard { top: LeaderboardEntry[]; me: LeaderboardEntry | null; participants: number }

export const challengesApi = {
  list: () => request<ChallengeList>('GET', '/api/challenges'),
  get: (id: string) => request<ChallengeDetail>('GET', `/api/challenges/${encodeURIComponent(id)}`),
  submit: (id: string, body: { submission_id: string; answer: StudentAnswer; hints_used: number; duration_ms: number }) =>
    request<ChallengeAttemptResult>('POST', `/api/challenges/${encodeURIComponent(id)}/attempts`, body),
  leaderboard: (subjectId: string) => request<Leaderboard>('GET', `/api/challenges/leaderboard?subject=${encodeURIComponent(subjectId)}`),
};

// ---------- Enseignant ----------

export interface GenerationConfig { available: boolean; model: string | null; reason: string | null; levels: Record<string, string> }

export interface TeacherChallengeItem {
  id: string; title: string; status: ChallengeStatus; level: number; xp: number;
  competency: { id: string; name: string; group: string | null };
  model: string | null; verification: { testsPassed?: number; total?: number; starterFails?: boolean };
  solves: number; createdAt: string; publishedAt: string | null; reviewedAt: string | null; reviewer: string | null;
}

export interface TeacherChallengeDetail {
  id: string; title: string; status: ChallengeStatus; level: number; levelLabel: string; xp: number;
  competency: { id: string; name: string };
  statement: string; starter: string; functionName: string; tests: Array<{ inputs: unknown[]; output: unknown }>;
  referenceSolution: string; hints: string[]; explanation: string;
  generator: { provider?: string; model?: string; promptVersion?: string; tries?: number; ms?: number; generatedAt?: string };
  verification: { testsPassed?: number; total?: number; starterFails?: boolean; ranAt?: string };
  solves: number; attempts: number;
}

export interface GenerationJob {
  id: string; subjectId: string; competencyId: string; competencyName: string; level: number; levelLabel: string; count: number;
  status: 'queued' | 'running' | 'done' | 'failed'; processed: number; accepted: string[]; rejected: Array<{ reasons: string[] }>;
  error: string | null; model: string; createdAt: string; finishedAt: string | null;
}

export const teacherChallengesApi = {
  config: () => request<GenerationConfig>('GET', '/api/teacher/challenges/config'),
  list: (subjectId: string) => request<TeacherChallengeItem[]>('GET', `/api/teacher/challenges?subject=${encodeURIComponent(subjectId)}`),
  get: (id: string) => request<TeacherChallengeDetail>('GET', `/api/teacher/challenges/${encodeURIComponent(id)}`),
  update: (id: string, patch: { title?: string; statement?: string; hints?: string[]; explanation?: string; xp?: number }) =>
    request<{ id: string }>('PATCH', `/api/teacher/challenges/${encodeURIComponent(id)}`, patch),
  generate: (body: { subject_id: string; competency_id: string; level: 1 | 2 | 3; count: number }) =>
    request<GenerationJob>('POST', '/api/teacher/challenges/generate', body),
  jobs: (subjectId: string) => request<GenerationJob[]>('GET', `/api/teacher/challenges/jobs?subject=${encodeURIComponent(subjectId)}`),
  transition: (id: string, action: 'publish' | 'reject' | 'archive') => request<{ id: string; status: ChallengeStatus }>('POST', `/api/teacher/challenges/${encodeURIComponent(id)}/${action}`, {}),
};
