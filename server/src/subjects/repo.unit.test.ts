// SYNC.2 — suppression d'un niveau encore utilisé (sql factice) : Postgres lève 23001 pour « on delete restrict ».
import { describe, it, expect } from 'vitest';
import type { Sql } from '../db/pool.js';
import { deleteLevel, isForeignKeyViolation } from './repo.js';

const failingSql = (code: string) =>
  (() => Promise.reject(Object.assign(new Error('violation'), { code }))) as unknown as Sql;
const okSql = (rows: unknown[]) => (() => Promise.resolve(rows)) as unknown as Sql;

describe('deleteLevel', () => {
  it('niveau référencé : 23001 (restrict) comme 23503 (foreign key) donnent in_use', async () => {
    await expect(deleteLevel(failingSql('23001'), 'id')).resolves.toBe('in_use');
    await expect(deleteLevel(failingSql('23503'), 'id')).resolves.toBe('in_use');
  });
  it('autre erreur : propagée', async () => {
    await expect(deleteLevel(failingSql('08006'), 'id')).rejects.toThrow('violation');
  });
  it('supprimé ou introuvable', async () => {
    await expect(deleteLevel(okSql([{ id: 'id' }]), 'id')).resolves.toBe('deleted');
    await expect(deleteLevel(okSql([]), 'id')).resolves.toBe('not_found');
  });
  it('isForeignKeyViolation reste limitée à 23503 (insertion avec un niveau inconnu)', () => {
    expect(isForeignKeyViolation({ code: '23503' })).toBe(true);
    expect(isForeignKeyViolation({ code: '23001' })).toBe(false);
  });
});
