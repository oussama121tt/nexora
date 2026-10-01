// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserSpeech } from './BrowserSpeech.js';

interface FakeUtterance {
  text: string;
  lang: string;
  rate: number;
  pitch: number;
  voice: SpeechSynthesisVoice | null;
  onstart: (() => void) | null;
  onboundary: ((event: SpeechSynthesisEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechSynthesisErrorEvent) => void) | null;
}

class TestUtterance implements FakeUtterance {
  text: string;
  lang = '';
  rate = 0;
  pitch = 0;
  voice: SpeechSynthesisVoice | null = null;
  onstart: (() => void) | null = null;
  onboundary: ((event: SpeechSynthesisEvent) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: SpeechSynthesisErrorEvent) => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function installSpeechSynthesis() {
  const voices = [
    { name: 'English', lang: 'en-US', localService: true },
    { name: 'Microsoft Denise - French (France)', lang: 'fr-FR', localService: true },
    { name: 'Google français', lang: 'fr-FR', localService: false }
  ] as SpeechSynthesisVoice[];
  const utterances: FakeUtterance[] = [];
  const synthesis = {
    speaking: false,
    getVoices: vi.fn(() => voices),
    speak: vi.fn((utterance: FakeUtterance) => {
      utterances.push(utterance);
    }),
    cancel: vi.fn()
  } as unknown as SpeechSynthesis;
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: synthesis });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', {
    configurable: true,
    value: TestUtterance
  });
  return { synthesis, utterances, voices };
}

describe('BrowserSpeech', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('choisit une voix française prioritaire et expose le texte exact', async () => {
    const fake = installSpeechSynthesis();
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour, comment allez-vous ?', tags: [] }, new AbortController().signal);
    await Promise.resolve();

    const utterance = fake.utterances[0];
    expect(utterance.text).toBe('Bonjour, comment allez-vous ?');
    expect(utterance.lang).toBe('fr-FR');
    expect(utterance.voice?.lang).toBe('fr-FR');

    utterance.onstart?.();
    utterance.onboundary?.({ charIndex: 8 } as SpeechSynthesisEvent);
    utterance.onend?.();
    await promise;

    expect(engine.getDebugInfo().boundaryEvents).toBe(1);
  });

  it('cancel est appelé par interrupt', () => {
    const fake = installSpeechSynthesis();
    const engine = new BrowserSpeech();

    engine.interrupt();

    expect(fake.synthesis.cancel).toHaveBeenCalledOnce();
  });

  it('texte vide ne crée aucune utterance', async () => {
    const fake = installSpeechSynthesis();
    const engine = new BrowserSpeech();

    await engine.speak({ text: ' \n ', tags: [] }, new AbortController().signal);

    expect(fake.synthesis.speak).not.toHaveBeenCalled();
  });
});
