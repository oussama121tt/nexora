// PERF.2 — DB_PREPARE : instructions préparées activées par défaut, 0 pour revenir en arrière, valeur inconnue refusée.
import { describe, it, expect } from 'vitest';
import { resolveDbPrepare } from './pool.js';

describe('resolveDbPrepare', () => {
  it('activées par défaut (absente ou vide)', () => {
    expect(resolveDbPrepare(undefined)).toBe(true);
    expect(resolveDbPrepare('')).toBe(true);
    expect(resolveDbPrepare(' 1 ')).toBe(true);
    expect(resolveDbPrepare('true')).toBe(true);
  });
  it('0 / false / off : désactivées', () => {
    for (const v of ['0', 'false', 'OFF']) expect(resolveDbPrepare(v)).toBe(false);
  });
  it('valeur inconnue : erreur claire', () => {
    expect(() => resolveDbPrepare('peut-être')).toThrow(/DB_PREPARE invalide/);
  });
});
