import { describe, it, expect } from 'vitest';
import { demoBadgeVisible } from './demoBadge.js';

describe('badge « Mode démo »', () => {
  it('visiteur non connecté, LLM en démo : affiché', () => {
    expect(demoBadgeVisible(true, null)).toBe(true);
  });
  it('compte connecté : jamais affiché, même en démo', () => {
    expect(demoBadgeVisible(true, { id: 'u1', name: 'Étudiant' })).toBe(false);
  });
  it('LLM hors démo : non affiché', () => {
    expect(demoBadgeVisible(false, null)).toBe(false);
  });
});
