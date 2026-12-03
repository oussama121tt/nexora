import { describe, it, expect } from 'vitest';
import { cleanName } from './profileText.js';

describe('profil : nom affiché', () => {
  it('nettoie les espaces', () => expect(cleanName('  Sami   Ben Ali ')).toEqual({ ok: true, name: 'Sami Ben Ali' }));
  it('refuse trop court, trop long, balises', () => {
    expect(cleanName(' a ').ok).toBe(false);
    expect(cleanName('x'.repeat(81)).ok).toBe(false);
    expect(cleanName('<b>Sami</b>').ok).toBe(false);
  });
});
