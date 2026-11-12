// FIX.2 (A3) — le mode est décidé avant d'enregistrer ; pas de repli après coup ; erreurs claires.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DictationController } from './DictationController.js';

function makeDom() {
  const input = document.createElement('input');
  const micButton = document.createElement('button');
  const status = document.createElement('div');
  status.hidden = true;
  const announcer = document.createElement('p');
  document.body.append(input, micButton, status, announcer);
  return { input, micButton, status, announcer };
}

function makeRecorder(blobSize = 5000) {
  return {
    start: vi.fn(async () => {}),
    stop: vi.fn(async () => new Blob([new Uint8Array(blobSize)], { type: 'audio/webm' })),
    elapsedMs: () => 0,
  };
}

function makeSpeech() {
  const handlers: Record<string, (x?: any) => void> = {};
  return {
    handlers,
    isSupported: () => true,
    onResult: (cb: (r: any) => void) => { handlers.result = cb; },
    onError: (cb: (c: string) => void) => { handlers.error = cb; },
    onEnd: (cb: () => void) => { handlers.end = cb; },
    start: vi.fn(),
    stop: vi.fn(),
  };
}

function jsonRes(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('mode décidé avant l\'enregistrement', () => {
  let dom: ReturnType<typeof makeDom>;
  beforeEach(() => { dom = makeDom(); });

  it('serveur indisponible : la dictée du navigateur démarre tout de suite, rien n\'est enregistré', async () => {
    const recorder = makeRecorder();
    const speech = makeSpeech();
    const fetchImpl = vi.fn(async (url: string) => (url.includes('/status') ? jsonRes(200, { available: false }) : jsonRes(500, {})));
    const addSystemMessage = vi.fn();
    const c = new DictationController({
      input: dom.input, micButton: dom.micButton, status: dom.status, announcer: dom.announcer,
      addSystemMessage, submit: vi.fn(async () => {}), isBusy: () => false, interrupt: vi.fn(),
      fetchImpl: fetchImpl as unknown as typeof fetch, speech: speech as never, recorder: recorder as never,
    });
    c.mount();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    await c.toggle();
    expect(recorder.start).not.toHaveBeenCalled();
    expect(speech.start).toHaveBeenCalledTimes(1);
    expect(c.getState()).toBe('browser');
  });

  it('erreur de la dictée du navigateur : message en français, retour à l\'état repos', async () => {
    const speech = makeSpeech();
    const addSystemMessage = vi.fn();
    const c = new DictationController({
      input: dom.input, micButton: dom.micButton, status: dom.status, announcer: dom.announcer,
      addSystemMessage, submit: vi.fn(async () => {}), isBusy: () => false, interrupt: vi.fn(),
      fetchImpl: vi.fn(async () => jsonRes(200, { available: false })) as unknown as typeof fetch,
      speech: speech as never, recorder: makeRecorder() as never,
    });
    c.mount();
    await c.toggle();
    speech.handlers.error!('network');
    expect(c.getState()).toBe('idle');
    expect(addSystemMessage).toHaveBeenCalledWith(expect.stringMatching(/connexion internet/));
  });
});

describe('serveur disponible', () => {
  let dom: ReturnType<typeof makeDom>;
  beforeEach(() => { dom = makeDom(); });

  it('transcrit, remplit le champ sans envoyer, et ne démarre jamais la dictée du navigateur', async () => {
    const recorder = makeRecorder();
    const speech = makeSpeech();
    const fetchImpl = vi.fn(async (url: string) => (url.includes('/status')
      ? jsonRes(200, { available: true })
      : jsonRes(200, { text: 'Bonjour' })));
    const submit = vi.fn(async () => {});
    const c = new DictationController({
      input: dom.input, micButton: dom.micButton, status: dom.status, announcer: dom.announcer,
      addSystemMessage: vi.fn(), submit, isBusy: () => false, interrupt: vi.fn(),
      fetchImpl: fetchImpl as unknown as typeof fetch, speech: speech as never, recorder: recorder as never,
    });
    c.mount();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    await c.toggle();
    expect(recorder.start).toHaveBeenCalledTimes(1);
    await c.toggle();
    await vi.waitFor(() => expect(dom.input.value).toBe('Bonjour'));
    expect(submit).not.toHaveBeenCalled();
    expect(speech.start).not.toHaveBeenCalled();
  });

  it('échec de transcription deux fois : « Transcription impossible, réessayez », pas de repli navigateur', async () => {
    const recorder = makeRecorder();
    const speech = makeSpeech();
    const transcribeCalls: number[] = [];
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('/status')) return jsonRes(200, { available: true });
      transcribeCalls.push(1);
      return jsonRes(503, { code: 'STT_UNAVAILABLE' });
    });
    const addSystemMessage = vi.fn();
    const c = new DictationController({
      input: dom.input, micButton: dom.micButton, status: dom.status, announcer: dom.announcer,
      addSystemMessage, submit: vi.fn(async () => {}), isBusy: () => false, interrupt: vi.fn(),
      fetchImpl: fetchImpl as unknown as typeof fetch, speech: speech as never, recorder: recorder as never,
    });
    c.mount();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    await c.toggle();
    await c.toggle();
    await vi.waitFor(() => expect(c.getState()).toBe('idle'));
    expect(transcribeCalls).toHaveLength(2);
    expect(speech.start).not.toHaveBeenCalled();
    expect(dom.announcer.textContent).toBe('Transcription impossible, réessayez.');
  });

  it('échec passager puis succès : un seul nouvel essai suffit', async () => {
    const recorder = makeRecorder();
    let n = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('/status')) return jsonRes(200, { available: true });
      n++;
      return n === 1 ? jsonRes(502, {}) : jsonRes(200, { text: 'Merci' });
    });
    const c = new DictationController({
      input: dom.input, micButton: dom.micButton, status: dom.status, announcer: dom.announcer,
      addSystemMessage: vi.fn(), submit: vi.fn(async () => {}), isBusy: () => false, interrupt: vi.fn(),
      fetchImpl: fetchImpl as unknown as typeof fetch, speech: makeSpeech() as never, recorder: recorder as never,
    });
    c.mount();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    await c.toggle();
    await c.toggle();
    await vi.waitFor(() => expect(dom.input.value).toBe('Merci'));
    expect(n).toBe(2);
  });

  it('erreur non réessayable (413) : message du serveur, pas de nouvel essai', async () => {
    const recorder = makeRecorder();
    let n = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes('/status')) return jsonRes(200, { available: true });
      n++;
      return jsonRes(413, { code: 'FILE_TOO_LARGE' });
    });
    const c = new DictationController({
      input: dom.input, micButton: dom.micButton, status: dom.status, announcer: dom.announcer,
      addSystemMessage: vi.fn(), submit: vi.fn(async () => {}), isBusy: () => false, interrupt: vi.fn(),
      fetchImpl: fetchImpl as unknown as typeof fetch, speech: makeSpeech() as never, recorder: recorder as never,
    });
    c.mount();
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalled());
    await c.toggle();
    await c.toggle();
    await vi.waitFor(() => expect(c.getState()).toBe('idle'));
    expect(n).toBe(1);
    expect(dom.announcer.textContent).toMatch(/60 secondes/);
  });
});
