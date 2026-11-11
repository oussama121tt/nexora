import { describe, it, expect } from 'vitest';
import { ttsModeFromQuery } from './SpeechQueue.js';

describe('ttsModeFromQuery (switch ?tts=)', () => {
  it('tts=browser force la voix du navigateur, quel que soit le mode par défaut', () => {
    expect(ttsModeFromQuery('?debug=1&tts=browser', 'auto')).toBe('browser');
    expect(ttsModeFromQuery('?tts=browser', 'server')).toBe('browser');
  });

  it('tts=mock garde le comportement serveur (tests)', () => {
    expect(ttsModeFromQuery('?tts=mock', 'auto')).toBe('server');
  });

  it('sans paramètre reconnu, le mode fourni reste « auto » (défaut inchangé)', () => {
    expect(ttsModeFromQuery('', 'auto')).toBe('auto');
    expect(ttsModeFromQuery('?debug=1', 'auto')).toBe('auto');
    expect(ttsModeFromQuery('?tts=inconnu', 'auto')).toBe('auto');
  });
});
