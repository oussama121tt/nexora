import { describe, it, expect } from 'vitest';
import { engineStatusText } from './engineStatus.js';

describe('libellé du moteur de voix', () => {
  it('inconnu : rien à afficher', () => {
    expect(engineStatusText({}, false)).toBeNull();
  });
  it('serveur, navigateur, secours', () => {
    expect(engineStatusText({ engine: 'server' }, false)).toBe('Moteur actif : serveur');
    expect(engineStatusText({ engine: 'browser', lipSyncLevel: 'estimé' }, false)).toBe('Moteur actif : navigateur, visèmes estimés (estimé)');
    expect(engineStatusText({ engine: 'server' }, true)).toBe('Voix de secours (bips)');
  });
  it('aucun brut « — » dans les libellés', () => {
    for (const t of [engineStatusText({ engine: 'server' }, false), engineStatusText({}, true)]) expect(t ?? '').not.toContain('—');
  });
});
