// UI.1b — AUTH_RATE_LIMIT_MAX : relevable hors production seulement.
import { describe, it, expect } from 'vitest';
import { authRateLimitOverride } from './config.js';

describe('authRateLimitOverride', () => {
  it('hors production : la valeur est appliquée', () => {
    expect(authRateLimitOverride({ NODE_ENV: 'development', AUTH_RATE_LIMIT_MAX: 1000 })).toEqual({ max: 1000, ignored: false });
    expect(authRateLimitOverride({ AUTH_RATE_LIMIT_MAX: 50 })).toEqual({ max: 50, ignored: false });
  });

  it('en production : la variable est ignorée, aucune valeur retournée', () => {
    const r = authRateLimitOverride({ NODE_ENV: 'production', AUTH_RATE_LIMIT_MAX: 1000 });
    expect(r).toEqual({ ignored: true });
    expect(r.max).toBeUndefined();
  });

  it('sans variable : aucun réglage, quel que soit l\'environnement', () => {
    expect(authRateLimitOverride({ NODE_ENV: 'production' })).toEqual({ ignored: false });
    expect(authRateLimitOverride({ NODE_ENV: 'development' })).toEqual({ ignored: false });
  });
});
