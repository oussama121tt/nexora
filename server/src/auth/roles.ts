// AUTH.1 — rôles de l'application. Stockés en texte dans la colonne user.role (plugin admin de Better Auth).
export const ROLES = ['student', 'teacher', 'admin'] as const;
export type Role = (typeof ROLES)[number];
export const DEFAULT_ROLE: Role = 'student';

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** true si le rôle figure dans la liste autorisée. */
export function hasAnyRole(role: string | null | undefined, allowed: readonly Role[]): boolean {
  return isRole(role) && allowed.includes(role);
}

/** Lecture seule des étudiants et de leur profil. */
export const TEACHER_PLUS: readonly Role[] = ['teacher', 'admin'];
export const ADMIN_ONLY: readonly Role[] = ['admin'];
