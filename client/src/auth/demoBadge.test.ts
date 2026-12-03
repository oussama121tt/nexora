import { describe, it, expect } from 'vitest';
import { DEMO_BADGE_TEXT, demoBadgeVisible } from './demoBadge.js';

describe('badge du mode démo (LLM simulé)', () => {
  it('visible dès que le LLM est simulé, connecté ou non', () => {
    expect(demoBadgeVisible(true)).toBe(true);
    expect(demoBadgeVisible(false)).toBe(false);
    expect(DEMO_BADGE_TEXT).toMatch(/simulées/);
  });
});
