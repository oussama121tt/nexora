// UI.2 — message de limitation : durée réelle si Retry-After est présent, sinon formulation générale.
import { describe, it, expect } from 'vitest';
import { accountErrorMessage, rateLimitMessage } from './authText.js';

describe('message de limitation (429)', () => {
  it('Retry-After en secondes : durée affichée', () => {
    expect(rateLimitMessage('30')).toBe('Trop de tentatives. Réessayez dans 30 secondes.');
    expect(rateLimitMessage('1')).toBe('Trop de tentatives. Réessayez dans 1 seconde.');
  });

  it('sans Retry-after ou valeur invalide : formulation générale', () => {
    expect(rateLimitMessage(null)).toBe('Trop de tentatives. Réessayez dans quelques secondes.');
    expect(rateLimitMessage('abc')).toBe('Trop de tentatives. Réessayez dans quelques secondes.');
    expect(rateLimitMessage('0')).toBe('Trop de tentatives. Réessayez dans quelques secondes.');
  });

  it('accountErrorMessage : 429 prime sur le message du corps', () => {
    expect(accountErrorMessage(429, { error: 'autre texte' }, '5')).toBe('Trop de tentatives. Réessayez dans 5 secondes.');
  });
});
