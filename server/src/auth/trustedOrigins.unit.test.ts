// FIX.1 — origines de confiance de Better Auth : 127.0.0.1:5173 en développement seulement.
import { describe, it, expect } from 'vitest';
import { trustedOriginsFor, TRUSTED_ORIGINS } from './config.js';

describe('origines de confiance', () => {
  it('développement : localhost 5173/5175 et 127.0.0.1:5173', () => {
    const origins = trustedOriginsFor(false);
    expect(origins).toContain('http://localhost:5173');
    expect(origins).toContain('http://localhost:5175');
    expect(origins).toContain('http://127.0.0.1:5173');
  });

  it('production : aucune origine supplémentaire', () => {
    expect(trustedOriginsFor(true)).toEqual(TRUSTED_ORIGINS);
    expect(trustedOriginsFor(true)).not.toContain('http://127.0.0.1:5173');
  });

  it('ne modifie pas la liste de base partagée', () => {
    trustedOriginsFor(false).push('http://exemple.test');
    expect(TRUSTED_ORIGINS).not.toContain('http://exemple.test');
  });
});
