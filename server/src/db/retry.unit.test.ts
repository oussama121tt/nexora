// SAVE.2b — nouvel essai unique : une connexion qui échoue une fois est rejouée ; une erreur SQL ne l'est jamais.
import { describe, it, expect } from 'vitest';
import { isRetryableConnectionError, withOneRetry } from './retry.js';

const netErr = (code: string) => Object.assign(new Error('réseau'), { code });

describe('withOneRetry', () => {
  it('connexion qui échoue une fois puis réussit : résultat obtenu après un seul nouvel essai', async () => {
    let calls = 0;
    const result = await withOneRetry(async () => {
      calls += 1;
      if (calls === 1) throw netErr('ETIMEDOUT');
      return 'ok';
    }, 0);
    expect(result).toBe('ok');
    expect(calls).toBe(2);
  });

  it('erreur SQL : aucun nouvel essai', async () => {
    let calls = 0;
    const sqlErr = Object.assign(new Error('violation'), { code: '23505' });
    await expect(withOneRetry(async () => { calls += 1; throw sqlErr; }, 0)).rejects.toBe(sqlErr);
    expect(calls).toBe(1);
  });

  it('deux échecs de connexion : un seul nouvel essai, puis erreur', async () => {
    let calls = 0;
    await expect(withOneRetry(async () => { calls += 1; throw netErr('ECONNRESET'); }, 0)).rejects.toThrow('réseau');
    expect(calls).toBe(2);
  });
});

describe('isRetryableConnectionError', () => {
  it('codes réseau et agrégat de tentatives : oui ; codes SQL : non', () => {
    expect(isRetryableConnectionError(netErr('ECONNREFUSED'))).toBe(true);
    const agg = Object.assign(new Error('x'), { name: 'AggregateError', errors: [netErr('ETIMEDOUT')] });
    expect(isRetryableConnectionError(agg)).toBe(true);
    expect(isRetryableConnectionError(Object.assign(new Error('x'), { code: '42P01' }))).toBe(false);
    expect(isRetryableConnectionError(null)).toBe(false);
  });
});
