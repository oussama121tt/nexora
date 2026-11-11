// UI.1b — choix de la base : serveur de test → DATABASE_URL_TEST si définie, sinon avertissement.
import { describe, it, expect } from 'vitest';
import { selectDatabaseUrl } from './config.js';

const DEV = 'dev-url-placeholder';
const TEST = 'test-url-placeholder';

describe('selectDatabaseUrl', () => {
  it('hors serveur de test : DATABASE_URL, même si DATABASE_URL_TEST existe', () => {
    expect(selectDatabaseUrl({ DATABASE_URL: DEV, DATABASE_URL_TEST: TEST })).toEqual({ url: DEV, usingTest: false });
  });

  it('serveur de test avec DATABASE_URL_TEST : la base de test est utilisée, sans avertissement', () => {
    expect(selectDatabaseUrl({ DATABASE_URL: DEV, DATABASE_URL_TEST: TEST, NEXORA_TEST_SERVER: '1' })).toEqual({ url: TEST, usingTest: true });
  });

  it('serveur de test sans DATABASE_URL_TEST : développement conservé, avertissement sans valeur', () => {
    const r = selectDatabaseUrl({ DATABASE_URL: DEV, NEXORA_TEST_SERVER: '1' });
    expect(r.url).toBe(DEV);
    expect(r.usingTest).toBe(false);
    expect(r.warning).toContain('DATABASE_URL_TEST absente');
    expect(r.warning).not.toContain(DEV);
  });
});
