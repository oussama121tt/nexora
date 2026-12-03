// AUTH.1 — appels au serveur de comptes (même origine, cookies de session Better Auth).
import { API_UNREACHABLE_MESSAGE, accountErrorMessage, authPageErrorMessage, isUnreachableResponse } from './authText.js';

export class AccountApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, message: string) {
    super(message);
    this.name = 'AccountApiError';
  }
}

interface ErrorBody {
  error?: string;
  code?: string;
  message?: string;
}

/** Traduit une réponse d'erreur en message affiché (par défaut : pages protégées par rôle). */
type ErrorMessageFn = (status: number, body: ErrorBody, retryAfter: string | null) => string;

/** Appel JSON même origine (cookies de session). Exporté pour les autres modules d'API (EX.1). */
export async function request<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, errorMessage: ErrorMessageFn = accountErrorMessage): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AccountApiError(0, undefined, 'Connexion impossible. Vérifiez le réseau.');
  }
  let hadJson = true;
  const json = (await res.json().catch(() => { hadJson = false; return {}; })) as T & ErrorBody;
  if (!res.ok && isUnreachableResponse(res.status, hadJson)) {
    throw new AccountApiError(res.status, 'API_UNREACHABLE', API_UNREACHABLE_MESSAGE);
  }
  if (!res.ok) {
    throw new AccountApiError(res.status, json.code, errorMessage(res.status, json, res.headers.get('Retry-After')));
  }
  return json as T;
}

export interface Me {
  id: string;
  name: string;
  email: string;
  role: string | null;
}

export interface MasteryItem {
  kc: string;
  name: string;
  p: number;
}

export interface WorkedItem extends MasteryItem {
  n?: number;
  ok?: number;
  parent?: string | null;
  parentName?: string | null;
}

export interface UnassessedItem {
  kc: string;
  name: string;
  parent: string | null;
  parentName: string | null;
}

export interface MasteryProfile {
  worked: WorkedItem[];
  gaps: MasteryItem[];
  strengths: MasteryItem[];
  /** KT.5 : compétences du parcours sans réponse (« À découvrir ») */
  unassessed?: UnassessedItem[];
}

export interface TeacherStudentRow {
  /** PH2.3 : null pour un étudiant inscrit qui n'a encore aucune activité (pas de profil à ouvrir). */
  id: string | null;
  name: string;
  answers: number;
  gaps: Array<{ name: string; p: number }> | null;
  lastActivity: string | null;
  /** PH2.3 : matières partagées avec l'enseignant (toutes ses matières actives pour l'administrateur). */
  subjects?: string[];
  /** PH2.3 : false si aucune de ces matières n'est suivie par le moteur KT (pas de lacunes calculées). */
  kt?: boolean;
}

/** PH2.2 — matière (vue publique de l'API). */
export interface Subject {
  id: string;
  code: string;
  name: string;
  description: string | null;
  level: { id: string; code: string | null; name: string | null } | null;
  ktCourse: string | null;
  archived: boolean;
  teachers: number;
  students: number;
}

export interface Level {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  subjects: number;
}

export interface EnrollmentRow {
  userId: string;
  name: string;
  email: string;
  role: string;
  banned: boolean;
  createdAt: string;
}

export interface SubjectInput {
  code?: string;
  name?: string;
  level_id?: string | null;
  description?: string | null;
  kt_course_slug?: string | null;
  archived?: boolean;
}

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  banned: boolean | null;
  banReason: string | null;
  createdAt: string;
}

export interface InviteRow {
  id: string;
  created_at: string;
  expires_at: string;
  max_uses: number;
  uses: number;
  revoked_at: string | null;
}

let sessionLue: Promise<Me | null> | null = null;

async function lireSession(): Promise<Me | null> {
  const session = await request<{ user?: { id: string; name: string; email: string; role?: string | null; banned?: boolean | null } } | null>('GET', '/api/auth/get-session');
  if (!session?.user || session.user.banned) return null;
  return { id: session.user.id, name: session.user.name, email: session.user.email, role: session.user.role ?? null };
}

/** Oublie la session lue (déconnexion, changement de nom) : le prochain me() relit le serveur. */
export function oublierSession(): void {
  sessionLue = null;
}

export const accountApi = {
  /**
   * Compte connecté, ou null. Lit la session Better Auth (200 avec null hors connexion) : aucune erreur 401
   * n'apparaît dans la console au chargement de la page.
   */
  async me(options: { fresh?: boolean } = {}): Promise<Me | null> {
    // SYNC.4 (repris de 1c3c503) — une seule lecture par chargement de page : la garde, le menu et la page
    // partagent la même promesse. fresh : relecture forcée (après une connexion ou une inscription dans la page).
    // Un échec n'est pas gardé : l'appel suivant relit la session.
    if (options.fresh || !sessionLue) {
      const lecture = lireSession();
      sessionLue = lecture;
      lecture.catch(() => {
        if (sessionLue === lecture) sessionLue = null;
      });
    }
    return sessionLue;
  },
  /** Mode démo annoncé par le serveur (UI.2). En cas d'échec : pas de mode démo. */
  async mode(): Promise<{ demo: boolean }> {
    try {
      const m = await request<{ demo?: boolean }>('GET', '/api/account-mode');
      return { demo: m.demo === true };
    } catch {
      return { demo: false };
    }
  },
  async signIn(email: string, password: string): Promise<void> {
    await request('POST', '/api/auth/sign-in/email', { email, password }, authPageErrorMessage);
  },
  async signUp(input: { name: string; email: string; password: string; teacherCode?: string }): Promise<void> {
    await request('POST', '/api/register', input, authPageErrorMessage);
  },
  /** Changement de mot de passe (Better Auth). revokeOthers : déconnecte les autres sessions. */
  async changePassword(currentPassword: string, newPassword: string, revokeOthers: boolean): Promise<void> {
    await request('POST', '/api/auth/change-password', { currentPassword, newPassword, revokeOtherSessions: revokeOthers });
  },
  /** Seul le nom est envoyé : le rôle et le blocage ne sont pas modifiables par le compte (vérifié côté serveur). */
  async updateName(name: string): Promise<void> {
    await request('POST', '/api/auth/update-user', { name });
    oublierSession();
  },
  async signOut(): Promise<void> {
    try {
      await request('POST', '/api/auth/sign-out', {});
    } finally {
      oublierSession();
    }
  },
  profile: () => request<MasteryProfile>('GET', '/api/me/profile'),
  teacherStudents: (subjectId?: string) =>
    request<TeacherStudentRow[]>('GET', subjectId ? `/api/teacher/students?subject=${encodeURIComponent(subjectId)}` : '/api/teacher/students'),
  /** PH2.3 : profile null (kt false) si l'étudiant ne partage aucune matière suivie par le KT. */
  teacherStudentProfile: (id: string) =>
    request<{ student: { id: string; name: string }; profile: MasteryProfile | null; kt?: boolean }>('GET', `/api/teacher/students/${encodeURIComponent(id)}/profile`),
  teacherSubjects: () => request<Subject[]>('GET', '/api/teacher/subjects'),
  mySubjects: () => request<Subject[]>('GET', '/api/me/subjects'),
  // PH2.2 — administration des niveaux, matières et inscriptions.
  levels: () => request<Level[]>('GET', '/api/admin/levels'),
  createLevel: (code: string, name: string, sortOrder = 0) => request<Level>('POST', '/api/admin/levels', { code, name, sort_order: sortOrder }),
  subjects: (includeArchived = false) => request<Subject[]>('GET', `/api/admin/subjects${includeArchived ? '?include_archived=1' : ''}`),
  ktCourses: () => request<{ catalog: string; courses: Array<{ slug: string; name: string | null; skills: number }> }>('GET', '/api/admin/kt-courses'),
  createSubject: (input: SubjectInput) => request<Subject>('POST', '/api/admin/subjects', input),
  updateSubject: (id: string, input: SubjectInput) => request<Subject>('PATCH', `/api/admin/subjects/${encodeURIComponent(id)}`, input),
  enrollments: (subjectId: string) =>
    request<{ subject: Subject; enrollments: EnrollmentRow[] }>('GET', `/api/admin/subjects/${encodeURIComponent(subjectId)}/enrollments`),
  enroll: (subjectId: string, userId: string) =>
    request<{ created: boolean }>('POST', `/api/admin/subjects/${encodeURIComponent(subjectId)}/enrollments`, { user_id: userId }),
  unenroll: (subjectId: string, userId: string) =>
    request('DELETE', `/api/admin/subjects/${encodeURIComponent(subjectId)}/enrollments/${encodeURIComponent(userId)}`),
  adminUsers: () => request<AdminUserRow[]>('GET', '/api/admin/users'),
  setRole: (id: string, role: string) => request('PATCH', `/api/admin/users/${encodeURIComponent(id)}/role`, { role }),
  ban: (id: string) => request('POST', `/api/admin/users/${encodeURIComponent(id)}/ban`, {}),
  unban: (id: string) => request('POST', `/api/admin/users/${encodeURIComponent(id)}/unban`, {}),
  invites: () => request<InviteRow[]>('GET', '/api/admin/teacher-invites'),
  createInvite: (expiresInDays: number, maxUses: number) =>
    request<{ id: string; code: string; expires_at: string; max_uses: number }>('POST', '/api/admin/teacher-invites', {
      expires_in_days: expiresInDays,
      max_uses: maxUses,
    }),
  revokeInvite: (id: string) => request('POST', `/api/admin/teacher-invites/${encodeURIComponent(id)}/revoke`, {}),
  /** DROITS — journal des actions sensibles (200 dernières). */
  audit: () => request<AuditRow[]>('GET', '/api/admin/audit'),
};

export interface AuditRow {
  id: string; actorId: string | null; actor: string | null; action: string; targetType: string; targetId: string | null;
  details: Record<string, unknown>; at: string;
}
