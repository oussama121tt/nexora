/**
 * NEXORA-FIX2 §2C.18 (2a) — journal horodaté des états et des clips, sous
 * `?debug=1` seulement : changements d'état (idle, listening, thinking,
 * speaking), d'humeur, fonds (mood) et gestes ponctuels joués, avec leur
 * raison (rotation d'attente, beat de segment, beat de régie, inactivité...).
 * Lecture : `window.__motionLog.get()`, remise à zéro : `.clear()`.
 */
export interface MotionEvent {
  /** ms depuis l'origine de la page (performance.now). */
  t: number;
  kind: 'state' | 'mood' | 'moodClip' | 'oneshot' | 'queued' | 'finished' | 'skipped';
  name: string;
  /** Couche (fond upper / ponctuel), intensité, raison, etc. */
  detail?: Record<string, unknown>;
}

const MAX_EVENTS = 2000;
let enabled = false;
const events: MotionEvent[] = [];
let pendingReason: string | null = null;

/** Active le journal (appelé par main.ts sous ?debug=1). */
export function enableMotionLog(): void {
  enabled = true;
  if (typeof window !== 'undefined') {
    (window as unknown as { __motionLog?: unknown }).__motionLog = { get: getMotionLog, clear: clearMotionLog };
  }
}

export function isMotionLogEnabled(): boolean {
  return enabled;
}

/** Ajoute un évènement (no-op hors debug). */
export function logMotion(kind: MotionEvent['kind'], name: string, detail?: Record<string, unknown>): void {
  if (!enabled) return;
  const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
  events.push(detail ? { t, kind, name, detail } : { t, kind, name });
  if (events.length > MAX_EVENTS) events.shift();
}

/** Raison du prochain geste demandé (posée par la régie juste avant playGesture). */
export function setMotionReason(reason: string | null): void {
  pendingReason = reason;
}

/** Lit et efface la raison en attente. */
export function takeMotionReason(): string | null {
  const r = pendingReason;
  pendingReason = null;
  return r;
}

export function getMotionLog(): MotionEvent[] {
  return events.slice();
}

export function clearMotionLog(): void {
  events.length = 0;
}
