import { describe, it, expect } from 'vitest';
import { formatStartupLog, type StartupLog } from './startupLog';

describe('startupLog — ligne de console (§2C.16)', () => {
  it('étapes triées, visibilité, rAF, plus longue tâche et ressources', () => {
    const l: StartupLog = {
      marks: [{ t: 4100, name: 'écran de chargement retiré' }, { t: 500, name: 'main() démarré' }, { t: 1400, name: 'VRM chargé', info: 'x' }],
      visibility: [{ t: 2000, state: 'hidden' }, { t: 229000, state: 'visible' }], visibilityAtStart: 'visible',
      rafDuringLoading: 12, maxRafGapMs: 227000, longestTask: { t: 3000, ms: 1042, origin: 'self' },
      resources: [{ name: 'VRM', startMs: 800, durationMs: 300, bytes: 42_500_000 }],
    };
    const s = formatStartupLog(l);
    expect(s.indexOf('main() démarré')).toBeLessThan(s.indexOf('VRM chargé'));
    expect(s).toContain('[x]');
    expect(s).toContain('2.00s hidden, 229.00s visible');
    expect(s).toContain('plus grand intervalle 227000 ms');
    expect(s).toContain('1042 ms à 3.00s self');
    expect(s).toContain('VRM 42.5 Mo en 300 ms');
    expect(formatStartupLog(null)).toBe('');
  });
});
