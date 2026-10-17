// @vitest-environment jsdom
// §2C.25 — préférence déterministe entre voix locales françaises, et voix réellement utilisée au diagnostic.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pickFrenchVoice } from './voiceSelection.js';
import { BrowserSpeech } from './BrowserSpeech.js';

const JULIE = { name: 'Microsoft Julie - French (France)', lang: 'fr-FR', localService: true };
const HORTENSE = { name: 'Microsoft Hortense - French (France)', lang: 'fr-FR', localService: true };
const PAUL = { name: 'Microsoft Paul - French (France)', lang: 'fr-FR', localService: true };

describe('préférence entre voix locales françaises (§2C.25)', () => {
  it('Hortense est choisie avant Julie, quel que soit l’ordre de la liste système', () => {
    expect(pickFrenchVoice([JULIE, HORTENSE, PAUL], false)?.name).toContain('Hortense');
    expect(pickFrenchVoice([HORTENSE, JULIE, PAUL], false)?.name).toContain('Hortense');
  });

  it('une voix féminine locale passe avant une masculine locale', () => {
    expect(pickFrenchVoice([PAUL, JULIE], false)?.name).toContain('Julie');
  });
});

describe('diagnostic : voix réellement utilisée (§2C.25)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('getDebugInfo expose la voix de la dernière phrase, pas seulement le choix manuel', async () => {
    const utterances: Array<{ voice: unknown; onstart: (() => void) | null; onend: (() => void) | null }> = [];
    class U { text: string; lang = ''; rate = 1; pitch = 1; voice: unknown = null; onstart = null as (() => void) | null; onboundary = null; onend = null as (() => void) | null; onerror = null; constructor(t: string) { this.text = t; utterances.push(this as never); } }
    const voices = [JULIE, HORTENSE];
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: U });
    Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: { getVoices: () => voices, speak: () => {}, cancel: () => {}, speaking: false } });
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();
    utterances[0].onstart?.();
    utterances[0].onend?.();
    await promise;
    expect(engine.getDebugInfo().voice).toContain('Hortense');
    expect(engine.getDebugInfo().engine).toContain('Hortense');
  });
});
