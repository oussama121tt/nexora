// NEXORA-KT — identifiant de session (localStorage "nexora.session"), envoyé dans x-nexora-session.
// Sans localStorage (navigation privée, données bloquées) : identifiant gardé en mémoire pour la page.
export const SESSION_KEY = 'nexora.session';
export const SESSION_HEADER = 'x-nexora-session';
const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;

let memoryId: string | null = null;

function newId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  let out = '';
  for (let i = 0; i < 32; i++) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

export function getSessionId(): string {
  if (memoryId) return memoryId;
  try {
    const stored = window.localStorage.getItem(SESSION_KEY);
    if (stored && SESSION_RE.test(stored)) {
      memoryId = stored;
      return stored;
    }
  } catch {
    /* stockage indisponible : on continue en mémoire */
  }
  const id = newId();
  memoryId = id;
  try {
    window.localStorage.setItem(SESSION_KEY, id);
  } catch {
    /* ignoré */
  }
  return id;
}

/** Identifiant d'une réponse KT (un par clic) : un nouvel essai réutilise le même. */
export function newSubmissionId(): string {
  return newId();
}

/** Réservé aux tests. */
export function resetSessionIdForTests(): void {
  memoryId = null;
}
