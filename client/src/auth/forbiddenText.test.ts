import { describe, it, expect } from 'vitest';
import { connectedAsText } from './forbiddenText.js';

describe('phrase « Accès refusé »', () => {
  it('élision correcte pour chaque rôle', () => {
    expect(connectedAsText('student')).toContain('en tant qu’étudiant');
    expect(connectedAsText('teacher')).toContain('en tant que professeur');
    expect(connectedAsText('admin')).toContain('en tant qu’administrateur');
  });
  it('pas de majuscule parasite ni de rôle brut', () => {
    for (const r of ['student', 'teacher', 'admin', null]) expect(connectedAsText(r)).not.toMatch(/en tant que [A-ZÉ]/);
  });
});
