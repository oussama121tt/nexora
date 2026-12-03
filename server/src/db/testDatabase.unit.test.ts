// SYNC.2 — base de test : réveil (--test) et choix de la base des tests d'intégration. Adresses fictives.
import { describe, it, expect } from 'vitest';
import { wakeTarget } from './wake.js';
import { applyTestDatabase, sameDatabase } from './testDatabaseEnv.js';

const DEV = 'postgresql://owner:dev@ep-dev-111-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require';
const DEV_DIRECT = 'postgresql://owner:dev@ep-dev-111.eu-central-1.aws.neon.tech/neondb?sslmode=require';
const TEST = 'postgresql://owner:test@ep-test-222.eu-central-1.aws.neon.tech/neondb?sslmode=require';

describe('db:wake --test (998ad80)', () => {
  it('--test réveille la base de test et seulement elle', () => {
    expect(wakeTarget(['node', 'wake.ts', '--test'], { DATABASE_URL: DEV, DATABASE_URL_TEST: TEST })).toEqual({ url: TEST });
  });
  it('--test sans DATABASE_URL_TEST : erreur, aucun repli sur la base de développement', () => {
    const t = wakeTarget(['node', 'wake.ts', '--test'], { DATABASE_URL: DEV });
    expect(t).toEqual({ error: expect.stringContaining('DATABASE_URL_TEST') });
    expect(JSON.stringify(t)).not.toContain('ep-dev');
  });
  it('sans --test : la base de développement', () => {
    expect(wakeTarget(['node', 'wake.ts'], { DATABASE_URL: DEV, DATABASE_URL_TEST: TEST })).toEqual({ url: DEV });
    expect(wakeTarget(['node', 'wake.ts'], {})).toEqual({ error: 'Aucune base configurée.' });
  });
});

describe('tests d’intégration : base de test uniquement', () => {
  it('remplace DATABASE_URL et DATABASE_URL_DIRECT par DATABASE_URL_TEST', () => {
    const env = { DATABASE_URL: DEV, DATABASE_URL_DIRECT: DEV_DIRECT, DATABASE_URL_TEST: TEST };
    expect(applyTestDatabase(env)).toEqual({ kind: 'test' });
    expect(env).toEqual({ DATABASE_URL: TEST, DATABASE_URL_DIRECT: TEST, DATABASE_URL_TEST: TEST });
  });
  it('base de développement configurée, DATABASE_URL_TEST absente ou vide : refus, variables inchangées', () => {
    for (const test of [undefined, '', '  ']) {
      const env = { DATABASE_URL: DEV, DATABASE_URL_TEST: test };
      const choice = applyTestDatabase(env);
      expect(choice.kind).toBe('refused');
      expect(env.DATABASE_URL).toBe(DEV);
    }
  });
  it('DATABASE_URL_TEST identique à la base de développement (même texte, autre paramètre, pooler) : refus sans afficher d’adresse', () => {
    const variants = [DEV, `${DEV}&channel_binding=require`, DEV_DIRECT];
    for (const test of variants) {
      const choice = applyTestDatabase({ DATABASE_URL: DEV, DATABASE_URL_DIRECT: DEV_DIRECT, DATABASE_URL_TEST: test });
      expect(choice.kind).toBe('refused');
      expect(JSON.stringify(choice)).not.toMatch(/neon\.tech|owner|dev@/);
    }
    // seule la base directe est définie : la comparaison se fait aussi avec elle
    expect(applyTestDatabase({ DATABASE_URL_DIRECT: DEV_DIRECT, DATABASE_URL_TEST: DEV }).kind).toBe('refused');
  });
  it('aucune base (CI) : rien ne change, les tests d’intégration s’ignorent eux-mêmes', () => {
    const env = {};
    expect(applyTestDatabase(env)).toEqual({ kind: 'none' });
    expect(env).toEqual({});
  });
  it('sameDatabase : autre hôte ou autre nom de base = bases différentes', () => {
    expect(sameDatabase(DEV, TEST)).toBe(false);
    expect(sameDatabase(DEV, DEV.replace('/neondb', '/neondb_test'))).toBe(false);
    expect(sameDatabase(DEV, DEV_DIRECT)).toBe(true);
  });
});
