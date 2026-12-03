// AUTH.1 — textes et règles d'affichage (fonctions pures, testées).
export type AccountRole = 'student' | 'teacher' | 'admin';

const ROLE_LABELS: Record<AccountRole, string> = {
  student: 'Étudiant',
  teacher: 'Professeur',
  admin: 'Administrateur',
};

export function roleLabel(role: string | null | undefined): string {
  return role && role in ROLE_LABELS ? ROLE_LABELS[role as AccountRole] : 'Compte';
}

/** Pourcentage affiché d'une maîtrise (0 à 1). */
export function masteryPercent(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  return `${Math.round(Math.min(1, Math.max(0, p)) * 100)} %`;
}

/** Message clair (français) pour une réponse d'erreur du serveur de comptes. */
/** Message de limitation : durée réelle si le serveur l'annonce (Retry-After, en secondes), sinon formulation générale. */
export function rateLimitMessage(retryAfter?: string | null): string {
  const s = Number(retryAfter);
  if (retryAfter && Number.isInteger(s) && s > 0) {
    return `Trop de tentatives. Réessayez dans ${s} seconde${s > 1 ? 's' : ''}.`;
  }
  return 'Trop de tentatives. Réessayez dans quelques secondes.';
}

/** FIX.1 — messages des pages /connexion et /inscription pour un 403 (origine refusée, compte bloqué, autre). */
export const ORIGIN_REFUSED_MESSAGE = "Adresse non reconnue. Ouvrez l'application sur http://localhost:5173.";
export const ACCOUNT_BLOCKED_MESSAGE = "Ce compte est bloqué. Contactez l'administration.";
export const SIGNIN_REFUSED_MESSAGE = 'Connexion refusée par le serveur. Réessayez.';

export const ACCOUNT_CREATED_NOTICE = 'Compte créé. Connectez-vous.';

/**
 * Serveur API injoignable : en développement, le proxy Vite répond 500 SANS corps JSON quand le serveur du port 3000
 * ne répond pas (démarrage en cours, arrêt, plantage). Distinct d'une erreur renvoyée par le serveur lui-même.
 */
export const API_UNREACHABLE_MESSAGE = 'Le serveur NEXORA ne répond pas (démarrage en cours ou arrêté). Attendez qu’il soit prêt, puis réessayez.';

/** true si une réponse d'erreur vient d'un intermédiaire et non du serveur API (5xx sans corps JSON). */
export function isUnreachableResponse(status: number, hadJsonBody: boolean): boolean {
  return status >= 500 && !hadJsonBody;
}

/** FIX.1c — base ou serveur injoignable pendant une connexion ou une inscription. */
export const UNAVAILABLE_MESSAGE = 'Service momentanément indisponible. Réessayez dans quelques secondes.';

/**
 * FIX.1b — échec après une inscription réussie (connexion automatique refusée) : le compte existe déjà,
 * donc le formulaire ne doit plus être soumettable (sinon « Un compte existe déjà » sur l'e-mail).
 * Le message d'erreur est gardé, et l'avis « Compte créé » avec un lien vers la connexion est ajouté.
 */
export function registerFailureView(accountCreated: boolean, message: string): { message: string; notice: string | null } {
  return accountCreated ? { message, notice: ACCOUNT_CREATED_NOTICE } : { message, notice: null };
}

/**
 * Message d'une réponse d'authentification (connexion, inscription). Le 403 n'y signifie jamais
 * « autre rôle » : l'origine refusée (INVALID_ORIGIN) et le compte bloqué (BANNED_USER) sont reconnus,
 * le reste donne un message générique. Les autres statuts suivent accountErrorMessage.
 */
export function authPageErrorMessage(status: number, body?: { error?: string; code?: string; message?: string }, retryAfter?: string | null): string {
  // FIX.1c : serveur ou base indisponible (500, 503) : message d'attente, pas « Une erreur est survenue ».
  if (status === 500 || status === 503) return UNAVAILABLE_MESSAGE;
  if (status === 403) {
    if (body?.code === 'INVALID_ORIGIN' || body?.message === 'Invalid origin') return ORIGIN_REFUSED_MESSAGE;
    if (body?.code === 'BANNED_USER') return ACCOUNT_BLOCKED_MESSAGE;
    return SIGNIN_REFUSED_MESSAGE;
  }
  return accountErrorMessage(status, body, retryAfter);
}

export function accountErrorMessage(status: number, body?: { error?: string; code?: string }, retryAfter?: string | null): string {
  if (status === 429) return rateLimitMessage(retryAfter);
  if (body?.code === 'INVALID_PASSWORD') return 'Mot de passe actuel incorrect.';
  if (body?.error && body.code !== 'VALIDATION_ERROR') return body.error;
  switch (status) {
    case 400:
      return body?.error ?? 'Vérifiez les champs saisis.';
    case 401:
      return 'E-mail ou mot de passe incorrect.';
    case 403:
      return 'Cette page est réservée à un autre rôle.';
    case 404:
      return 'Élément introuvable.';
    case 409:
      return 'Un compte existe déjà avec cet e-mail.';
    case 429:
      return 'Trop de tentatives. Réessayez dans une minute.';
    case 503:
      return 'Service momentanément indisponible. Réessayez.';
    default:
      return 'Une erreur est survenue. Réessayez.';
  }
}

/** Mot de passe : 8 caractères minimum (règle v1, sans vérification d'e-mail). */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return 'Le mot de passe doit comporter 8 caractères minimum.';
  if (password.length > 128) return 'Le mot de passe est trop long (128 caractères maximum).';
  return null;
}

export function emailProblem(email: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? null : 'Adresse e-mail invalide.';
}
