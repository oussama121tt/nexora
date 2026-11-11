// UI.1 — routage des pages de compte (fonctions pures, testées).
// Chaque page est une vraie adresse (Vite multi-pages) : ce module décide qui voit quoi.
import type { AccountRole } from './authText.js';

export const TUTRICE_PATH = '/';
export const LOGIN_PATH = '/connexion';
export const REGISTER_PATH = '/inscription';
export const PROFILE_PATH = '/profil';
export const TEACHER_PATH = '/prof';
export const ADMIN_PATH = '/admin';

/** Pages protégées et rôles autorisés. Les autres pages (tutrice, connexion, inscription) sont publiques. */
export const PROTECTED_ACCESS: Readonly<Record<string, readonly AccountRole[]>> = {
  [PROFILE_PATH]: ['student', 'teacher', 'admin'],
  [TEACHER_PATH]: ['teacher', 'admin'],
  [ADMIN_PATH]: ['admin'],
};

const KNOWN_PATHS = new Set([TUTRICE_PATH, LOGIN_PATH, REGISTER_PATH, PROFILE_PATH, TEACHER_PATH, ADMIN_PATH]);

/** Page d'accueil selon le rôle : étudiant → tutrice, professeur → tableau de bord, admin → administration. */
export function homeFor(role: AccountRole | null | undefined): string {
  if (role === 'teacher') return TEACHER_PATH;
  if (role === 'admin') return ADMIN_PATH;
  return TUTRICE_PATH;
}

/**
 * Adresse demandée (paramètre « next ») acceptée seulement si c'est une page connue du site :
 * pas d'adresse externe, pas de protocole, pas de chemin relatif inattendu.
 */
export function safeNext(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  const path = raw.split(/[?#]/)[0];
  return KNOWN_PATHS.has(path) ? path : null;
}

/** true si le rôle peut voir la page (pages publiques : toujours). */
export function canAccess(path: string, role: AccountRole | null | undefined): boolean {
  const allowed = PROTECTED_ACCESS[path];
  if (!allowed) return true;
  return role !== null && role !== undefined && allowed.includes(role);
}

export type GuardDecision =
  | { kind: 'allow' }
  | { kind: 'login'; next: string }
  | { kind: 'forbidden' };

/**
 * Décision pour une page protégée :
 * - pas connecté → connexion, avec la page demandée pour y revenir ;
 * - connecté sans le bon rôle → accès refusé ;
 * - sinon → la page.
 */
export function guardFor(path: string, role: AccountRole | null | undefined): GuardDecision {
  if (!PROTECTED_ACCESS[path]) return { kind: 'allow' };
  if (role === null || role === undefined) return { kind: 'login', next: path };
  return canAccess(path, role) ? { kind: 'allow' } : { kind: 'forbidden' };
}

/** Destination après connexion : la page demandée si le rôle y a accès, sinon la page du rôle. */
export function afterLoginTarget(role: AccountRole | null | undefined, next: string | null | undefined): string {
  const page = safeNext(next);
  if (page && canAccess(page, role)) return page;
  return homeFor(role);
}

/** Adresse de connexion avec retour vers la page demandée. */
export function loginUrl(next: string): string {
  return `${LOGIN_PATH}?next=${encodeURIComponent(next)}`;
}
