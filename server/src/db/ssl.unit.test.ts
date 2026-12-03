// PH2.1 — choix du chiffrement Postgres : défaut inchangé pour Neon, désactivable pour une base locale.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { resolveDbSsl, isLocalHost, withoutSslMode, DbSslConfigError } from './ssl.js';
import { createAuthPool } from '../auth/config.js';

const NEON = 'postgresql://u:p@ep-exemple-123.eu-central-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require';
const LOCAL = 'postgresql://postgres@localhost:5432/nexora';

describe('resolveDbSsl', () => {
  it('Neon sans DB_SSL : SSL requis (comportement inchangé)', () => {
    expect(resolveDbSsl(NEON, '')).toBe('require');
  });
  it('URL locale sans réglage : SSL requis par défaut (sûr)', () => {
    expect(resolveDbSsl(LOCAL, '')).toBe('require');
  });
  it('sslmode=disable dans l’URL : pas de SSL', () => {
    expect(resolveDbSsl(`${LOCAL}?sslmode=disable`, '')).toBe('disable');
  });
  it('DB_SSL explicite prioritaire sur l’URL', () => {
    expect(resolveDbSsl(`${LOCAL}?sslmode=disable`, 'require')).toBe('require');
    expect(resolveDbSsl(NEON, 'disable')).toBe('disable');
    expect(resolveDbSsl(NEON, ' DISABLE ')).toBe('disable');
  });
  it('DB_SSL vide = absente', () => {
    expect(resolveDbSsl(NEON, '')).toBe('require');
  });
  it('DB_SSL inconnue : erreur explicite, sans repli silencieux', () => {
    expect(() => resolveDbSsl(LOCAL, 'off')).toThrow(DbSslConfigError);
  });
  it('URL illisible : SSL requis', () => {
    expect(resolveDbSsl('pas une url', '')).toBe('require');
  });
});

describe('outils', () => {
  it('isLocalHost', () => {
    expect(isLocalHost(LOCAL)).toBe(true);
    expect(isLocalHost('postgresql://u@127.0.0.1/db')).toBe(true);
    expect(isLocalHost(NEON)).toBe(false);
  });
  it('withoutSslMode retire seulement sslmode', () => {
    const out = withoutSslMode(NEON);
    expect(out).not.toContain('sslmode');
    expect(out).toContain('channel_binding=require');
  });
});

describe('createAuthPool', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('Neon : vérification du certificat conservée', async () => {
    vi.stubEnv('DB_SSL', '');
    const pool = createAuthPool(NEON);
    expect((pool as unknown as { options: { ssl: unknown } }).options.ssl).toEqual({ rejectUnauthorized: true });
    await pool.end();
  });
  it('base locale avec DB_SSL=disable : pas de SSL', async () => {
    vi.stubEnv('DB_SSL', 'disable');
    const pool = createAuthPool(LOCAL);
    expect((pool as unknown as { options: { ssl: unknown } }).options.ssl).toBe(false);
    await pool.end();
  });
});
