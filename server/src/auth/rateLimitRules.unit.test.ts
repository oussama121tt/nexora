// SYNC.4 (repris de 1c3c503) — la lecture de session a sa propre règle ; connexion et inscription restent strictes.
import { describe, it, expect } from 'vitest';
import { authRateLimitRules } from './config.js';

describe('règles de limitation Better Auth', () => {
  it('connexion et inscription : 3 tentatives par 10 s sans variable de test', () => {
    const r = authRateLimitRules(undefined);
    expect(r['/sign-in/email']).toEqual({ window: 10, max: 3 });
    expect(r['/sign-up/email']).toEqual({ window: 10, max: 3 });
  });

  it('avec le plafond de test : connexion et inscription suivent ce plafond, get-session inchangé', () => {
    const r = authRateLimitRules(1000);
    expect(r['/sign-in/email'].max).toBe(1000);
    expect(r['/sign-up/email'].max).toBe(1000);
    expect(r['/get-session']).toEqual({ window: 60, max: 600 });
  });

  it('get-session : assez large pour dix rechargements rapides, sans 429', () => {
    const r = authRateLimitRules(undefined);
    expect(r['/get-session'].max).toBeGreaterThanOrEqual(30);
  });
});
