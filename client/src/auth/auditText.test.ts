import { describe, it, expect } from 'vitest';
import { auditActionLabel, auditDetail } from './auditText.js';
import type { AuditRow } from './accountApi.js';

const row = (p: Partial<AuditRow>): AuditRow => ({ id: '1', actorId: 'a', actor: 'Admin', action: 'user.role', targetType: 'user', targetId: 'u1', details: {}, at: '2026-11-26T20:00:00Z', ...p });

describe('journal d’audit : libellés', () => {
  it('action connue traduite, inconnue laissée telle quelle', () => {
    expect(auditActionLabel('user.role')).toBe('Rôle modifié');
    expect(auditActionLabel('autre.chose')).toBe('autre.chose');
  });
  it('détails : noms résolus quand connus, identifiant sinon', () => {
    const names = new Map([['u1', 'Sami B.'], ['s1', 'Python']]);
    expect(auditDetail(row({ details: { from: 'student', to: 'teacher' } }), names)).toBe('Sami B. : student → teacher');
    expect(auditDetail(row({ action: 'enrollment.add', targetType: 'enrollment', details: { userId: 'u2', subjectId: 's1' } }), names)).toBe('u2 — matière Python');
  });
});
