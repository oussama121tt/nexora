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

function installSpeechSynthesis(customVoices?: SpeechSynthesisVoice[]) {
  const voices = customVoices ?? [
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

  it('sans boundary events : un seul avertissement pour deux phrases', async () => {
    const fake = installSpeechSynthesis();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = new BrowserSpeech();
    for (const text of ['Première phrase.', 'Deuxième phrase.']) {
      const promise = engine.speak({ text, tags: [] }, new AbortController().signal);
      await Promise.resolve();
      const utterance = fake.utterances[fake.utterances.length - 1];
      utterance.onstart?.();
      utterance.onend?.();
      await promise;
    }
    const lipsyncWarns = warn.mock.calls.filter((args) =>
      String(args[0]).includes('boundary events'));
    expect(lipsyncWarns.length).toBe(1);
    expect(engine.getDebugInfo().boundarySupported).toBe(false);
  });

  it('texte vide ne crée aucune utterance', async () => {
    const fake = installSpeechSynthesis();
    const engine = new BrowserSpeech();

    await engine.speak({ text: ' \n ', tags: [] }, new AbortController().signal);

    expect(fake.synthesis.speak).not.toHaveBeenCalled();
  });

  it('rate 1,0 / pitch 1,05 (C5 LOT 2C)', async () => {
    const fake = installSpeechSynthesis();
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();

    const utterance = fake.utterances[0];
    expect(utterance.rate).toBe(1.0);
    expect(utterance.pitch).toBe(1.05);

    utterance.onstart?.();
    utterance.onend?.();
    await promise;
  });

  it('Hortense prioritaire sur Google français (C5 LOT 2C)', async () => {
    const fake = installSpeechSynthesis([
      { name: 'English', lang: 'en-US', localService: true },
      { name: 'Google français', lang: 'fr-FR', localService: false },
      { name: 'Microsoft Hortense - French (France)', lang: 'fr-FR', localService: true }
    ] as SpeechSynthesisVoice[]);
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();

    expect(fake.utterances[0].voice?.name).toContain('Hortense');

    fake.utterances[0].onstart?.();
    fake.utterances[0].onend?.();
    await promise;
  });
});

describe('BrowserSpeech — sélection automatique et repli (§2C.22)', () => {
  const ONLINE_DENISE = { name: 'Microsoft Denise Online (Natural) - French (France)', lang: 'fr-FR', localService: false } as SpeechSynthesisVoice;
  const LOCAL_HORTENSE = { name: 'Microsoft Hortense - French (France)', lang: 'fr-FR', localService: true } as SpeechSynthesisVoice;
  const GOOGLE = { name: 'Google français', lang: 'fr-FR', localService: false } as SpeechSynthesisVoice;

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('choix automatique : la voix neuronale féminine est prise, sans être mémorisée', async () => {
    const fake = installSpeechSynthesis([LOCAL_HORTENSE, ONLINE_DENISE]);
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();
    expect(fake.utterances[0].voice?.name).toContain('Denise');
    expect(engine.getSelectedVoice()).toBeNull();
    expect(localStorage.getItem('vrm-chat-browser-voice-v2')).toBeNull();
    fake.utterances[0].onstart?.();
    fake.utterances[0].onend?.();
    await promise;
  });

  it('un choix manuel reste prioritaire et est mémorisé sous la nouvelle clé', async () => {
    const fake = installSpeechSynthesis([LOCAL_HORTENSE, ONLINE_DENISE, GOOGLE]);
    const engine = new BrowserSpeech();
    engine.setVoice('Google français');
    expect(localStorage.getItem('vrm-chat-browser-voice-v2')).toBe('Google français');
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();
    expect(fake.utterances[0].voice?.name).toBe('Google français');
    fake.utterances[0].onstart?.();
    fake.utterances[0].onend?.();
    await promise;
  });

  it("l'ancienne clé (voix automatique enregistrée par l'ancien code) n'est pas lue comme un choix", async () => {
    localStorage.setItem('vrm-chat-browser-voice', 'Google français');
    const fake = installSpeechSynthesis([LOCAL_HORTENSE, GOOGLE]);
    const engine = new BrowserSpeech();
    expect(engine.getSelectedVoice()).toBeNull();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();
    expect(fake.utterances[0].voice?.name).toContain('Hortense');
    fake.utterances[0].onstart?.();
    fake.utterances[0].onend?.();
    await promise;
  });

  it('erreur réseau d’une voix en ligne : repli une fois vers une voix locale, sans blocage', async () => {
    const fake = installSpeechSynthesis([ONLINE_DENISE, LOCAL_HORTENSE]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();
    expect(fake.utterances[0].voice?.name).toContain('Denise');
    fake.utterances[0].onerror?.({ error: 'network' } as SpeechSynthesisErrorEvent);
    await flush();
    expect(fake.utterances.length).toBe(2);
    expect(fake.utterances[1].voice?.name).toContain('Hortense');
    fake.utterances[1].onstart?.();
    fake.utterances[1].onend?.();
    await promise;
    expect(warn.mock.calls.some((args) => String(args[0]).includes('repli'))).toBe(true);
  });

  it('voix en ligne sans démarrage après 4 s : annulée puis repli local', async () => {
    vi.useFakeTimers();
    const fake = installSpeechSynthesis([ONLINE_DENISE, LOCAL_HORTENSE]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.utterances.length).toBe(1);
    await vi.advanceTimersByTimeAsync(4000);
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.synthesis.cancel).toHaveBeenCalled();
    expect(fake.utterances.length).toBe(2);
    expect(fake.utterances[1].voice?.name).toContain('Hortense');
    fake.utterances[1].onstart?.();
    fake.utterances[1].onend?.();
    await promise;
  });

  it('une voix locale en erreur ne déclenche pas de repli', async () => {
    const fake = installSpeechSynthesis([LOCAL_HORTENSE]);
    const engine = new BrowserSpeech();
    const promise = engine.speak({ text: 'Bonjour.', tags: [] }, new AbortController().signal);
    await Promise.resolve();
    fake.utterances[0].onerror?.({ error: 'network' } as SpeechSynthesisErrorEvent);
    await expect(promise).rejects.toThrow('speechSynthesis: network');
    expect(fake.utterances.length).toBe(1);
  });

  it('stockage indisponible : la lecture et le choix manuel ne lèvent pas', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    installSpeechSynthesis([LOCAL_HORTENSE]);
    const engine = new BrowserSpeech();
    expect(() => engine.setVoice('Microsoft Hortense - French (France)')).not.toThrow();
    expect(engine.getSelectedVoice()?.name).toContain('Hortense');
  });
});
