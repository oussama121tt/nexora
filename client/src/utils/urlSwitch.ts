/**
 * NEXORA-FIX2 §2C.14 — interrupteur URL `?<name>=0|1` : 0 et 1 explicites,
 * toute autre valeur (ou absence) donne `fallback`.
 */
export function readSwitch(search: string | null, name: string, fallback: boolean): boolean {
  if (search === null) return fallback;
  const raw = new URLSearchParams(search).get(name);
  if (raw === '0') return false;
  if (raw === '1') return true;
  return fallback;
}

/** Interrupteur lu depuis l'URL courante (fallback hors navigateur). */
export function readSwitchFromLocation(name: string, fallback: boolean): boolean {
  return readSwitch(typeof window !== 'undefined' ? window.location.search : null, name, fallback);
}
