// PERF.2 — état du serveur avant le premier mot : texte affiché, puis retiré au premier texte de la réponse.
import { describe, it, expect } from 'vitest';
import { statusText } from './ChatUI.js';

describe('statusText', () => {
  it('recherche et rédaction : textes affichés', () => {
    expect(statusText({ type: 'status', step: 'search' })).toBe('Je cherche dans tes cours…');
    expect(statusText({ type: 'status', step: 'writing' })).toBe('Je rédige ma réponse…');
  });
  it('autres événements ou étape inconnue : rien', () => {
    expect(statusText({ type: 'sources', sources: [] })).toBeNull();
    expect(statusText({ type: 'status', step: 'autre' })).toBeNull();
    expect(statusText(null)).toBeNull();
  });
});
