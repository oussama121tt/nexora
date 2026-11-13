// AUTH.1 — appels au serveur de comptes (même origine, cookies de session Better Auth).
import { accountErrorMessage, authPageErrorMessage } from './authText.js';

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

async function request<T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, errorMessage: ErrorMessageFn = accountErrorMessage): Promise<T> {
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
  const json = (await res.json().catch(() => ({}))) as T & ErrorBody;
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
  id: string;
  name: string;
  answers: number;
  gaps: Array<{ name: string; p: number }> | null;
  lastActivity: string | null;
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

export const accountApi = {
  /**
   * Compte connecté, ou null. Lit la session Better Auth (200 avec null hors connexion) : aucune erreur 401
   * n'apparaît dans la console au chargement de la page.
   */
  async me(options: { fresh?: boolean } = {}): Promise<Me | null> {
    // Une seule lecture par chargement de page : tous les modules partagent la même promesse.
    // fresh : relecture forcée (après une connexion ou une inscription dans la même page).
    if (options.fresh || !sessionLue) {
      sessionLue = lireSession().catch((err: unknown) => {
        sessionLue = null;
        throw err;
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
  async signOut(): Promise<void> {
    await request('POST', '/api/auth/sign-out', {});
  },
  profile: () => request<MasteryProfile>('GET', '/api/me/profile'),
  teacherStudents: () => request<TeacherStudentRow[]>('GET', '/api/teacher/students'),
  teacherStudentProfile: (id: string) =>
    request<{ student: { id: string; name: string }; profile: MasteryProfile }>('GET', `/api/teacher/students/${encodeURIComponent(id)}/profile`),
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
};
