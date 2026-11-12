// @vitest-environment jsdom
// §2C.24 — chaîne de voix dans la file : repli serveur -> navigateur, notification unique, délai.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SpeechQueue } from './SpeechQueue.js';
import type { Segment } from '../app/types.js';

function status(body: Record<string, unknown>) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => body })));
}

function setup(opts: { synthesize: (...args: unknown[]) => Promise<unknown> }) {
  const ttsClient = { synthesize: vi.fn(opts.synthesize), onFallback: vi.fn() };
  const speechPlayer = { setOnSegmentEnd: vi.fn(), schedule: vi.fn(async () => {}) };
  const browserSpeech = {
    getVoices: () => [],
    getSelectedVoice: () => null,
    speak: vi.fn(async () => {}),
    clear: vi.fn(),
    interrupt: vi.fn(),
    getDebugInfo: () => ({ engine: 'browser:test', lipSyncLevel: 'B-speech', boundaryEvents: 0, boundarySupported: true, estimatedDurationMs: 0 }),
  };
  const queue = new SpeechQueue(
    ttsClient as never,
    speechPlayer as never,
    {} as never,
    browserSpeech as never,
    'auto',
  );
  const notify = vi.fn();
  queue.setChainNotifier(notify);
  return { queue, ttsClient, browserSpeech, notify };
}

function segment(id: number, text: string): Segment {
  return { id, text, tags: [], state: 'pending' };
}

describe('SpeechQueue — chaîne de voix (§2C.24)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('serveur en erreur : la phrase bascule sur le navigateur, les suivantes aussi, un seul message de repli', async () => {
    status({ configured: 'openai', provider: 'openai', hasKey: true, ready: true, voice: 'nova' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { queue, ttsClient, browserSpeech, notify } = setup({
      synthesize: async () => { throw new Error('TTS request failed: 500'); },
    });

    queue.beginConversation();
    queue.enqueue(segment(1, 'Premiere phrase.'));
    queue.enqueue(segment(2, 'Deuxieme phrase.'));
    queue.completeConversation();

    await vi.waitFor(() => expect(browserSpeech.speak).toHaveBeenCalledTimes(2));
    // TTS.2 : le repli ne vaut que pour la phrase en cours ; le serveur est réessayé pour la phrase suivante
    // (une seule tentative par phrase, pause seulement après 3 échecs d'affilée).
    expect(ttsClient.synthesize).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(String(notify.mock.calls[0][0])).toContain('Voix de secours');
    expect(warn.mock.calls.some((args) => String(args[0]).includes('[tts]'))).toBe(true);
  });

  it('serveur prêt et audio reçu : aucun repli, le serveur joue la phrase', async () => {
    status({ configured: 'openai', provider: 'openai', hasKey: true, ready: true, voice: 'nova' });
    const { queue, ttsClient, browserSpeech, notify } = setup({
      synthesize: async () => ({ buffer: {} as AudioBuffer, timing: { type: 'none' }, durationMs: 100 }),
    });

    queue.beginConversation();
    queue.enqueue(segment(1, 'Bonjour.'));
    queue.completeConversation();

    await vi.waitFor(() => expect(ttsClient.synthesize).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(queue.getDebugInfo()).toMatchObject({ engine: 'server', chain: 'openai' }));
    expect(browserSpeech.speak).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it('serveur non prêt (clé absente) : le navigateur est choisi sans appel serveur', async () => {
    status({ configured: 'openai', provider: 'openai', hasKey: false, ready: false, voice: null });
    const { queue, ttsClient, browserSpeech } = setup({ synthesize: async () => ({}) });

    queue.beginConversation();
    queue.enqueue(segment(1, 'Bonjour.'));
    queue.completeConversation();

    await vi.waitFor(() => expect(browserSpeech.speak).toHaveBeenCalledTimes(1));
    expect(ttsClient.synthesize).not.toHaveBeenCalled();
  });

  it('serveur sans audio pendant plus de 6 s : délai, repli navigateur', async () => {
    status({ configured: 'openai', provider: 'openai', hasKey: true, ready: true, voice: 'nova' });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { queue, browserSpeech, notify } = setup({
      // ne répond jamais : seul le délai de la chaîne peut faire avancer la file
      synthesize: (_text: unknown, _voice: unknown, signal: unknown) => new Promise((_resolve, reject) => {
        (signal as AbortSignal).addEventListener('abort', () => reject(new Error('aborted')));
      }),
    });

    queue.beginConversation();
    queue.enqueue(segment(1, 'Bonjour.'));
    queue.completeConversation();

    await vi.waitFor(() => expect(browserSpeech.speak).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(notify).toHaveBeenCalledTimes(1);
  }, 12000);
});

describe('SpeechQueue — pause entre phrases (§2C.26)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('une pause de 250 ms sépare deux phrases consécutives (valeur par défaut)', async () => {
    const { queue, browserSpeech } = setup({ synthesize: async () => ({}) });
    const times: number[] = [];
    browserSpeech.speak = vi.fn(async () => { times.push(performance.now()); }) as never;
    // mode navigateur : pas d'appel serveur
    status({ configured: 'mock', provider: 'mock', hasKey: false, ready: false, voice: null });
    queue.beginConversation();
    queue.enqueue(segment(1, 'Premiere.'));
    queue.enqueue(segment(2, 'Deuxieme.'));
    queue.completeConversation();
    await vi.waitFor(() => expect(times.length).toBe(2), { timeout: 4000 });
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(240);
  }, 8000);
});
