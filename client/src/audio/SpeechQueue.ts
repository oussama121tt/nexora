import { TTSClient } from '../tts/TTSClient.js';
import { SpeechPlayer } from './SpeechPlayer.js';
import { AudioClock } from './AudioClock.js';
import { Segment } from '../app/types.js';
import { BrowserSpeech } from '../tts/BrowserSpeech.js';
import { config } from '../config.js';
import { VoiceChain, buildChain, isBrowserLevel, CHAIN_LABELS, SERVER_FIRST_AUDIO_TIMEOUT_MS, type ChainLevel, type ServerVoiceStatus } from '../tts/voiceChain.js';
import { pickNaturalFrenchFemale } from '../tts/voiceSelection.js';

/** Segment de file avec le moteur retenu pour la phrase (§2C.24). */
type QueuedSegment = Segment & { engine?: 'server' | 'browser'; level?: ChainLevel | null; tried?: Set<ChainLevel> };
type ServerResult = Awaited<ReturnType<TTSClient['synthesize']>>;

/**
 * Mode forcé par l'URL : `?tts=mock` → serveur (tests), `?tts=browser` → voix du navigateur
 * uniquement, aucun appel TTS serveur. Sans paramètre reconnu : le mode fourni (défaut « auto »).
 */
export function ttsModeFromQuery(search: string, fallback: 'auto' | 'server' | 'browser'): 'auto' | 'server' | 'browser' {
  const value = new URLSearchParams(search).get('tts');
  if (value === 'mock') return 'server';
  if (value === 'browser') return 'browser';
  return fallback;
}

export interface SpeechQueueEvents {
  segmentStart: (segment: Segment) => void;
  segmentEnd: (segment: Segment) => void;
  queueEmpty: () => void;
  error: (segment: Segment, error: Error) => void;
}

type SpeechQueueEventMap = {
  segmentStart: (segment: Segment) => void;
  segmentEnd: (segment: Segment) => void;
  queueEmpty: () => void;
  error: (segment: Segment, error: Error) => void;
};
type StoredCallback = (...args: never[]) => void;

class SimpleEventEmitter {
  private events: Map<string, StoredCallback[]> = new Map();

  on(event: 'segmentStart', callback: SpeechQueueEventMap['segmentStart']): void;
  on(event: 'segmentEnd', callback: SpeechQueueEventMap['segmentEnd']): void;
  on(event: 'queueEmpty', callback: SpeechQueueEventMap['queueEmpty']): void;
  on(event: 'error', callback: SpeechQueueEventMap['error']): void;
  on(event: string, callback: StoredCallback): void {
    const callbacks = this.events.get(event) ?? [];
    callbacks.push(callback as unknown as StoredCallback);
    this.events.set(event, callbacks);
  }

  emit(event: string, ...args: unknown[]): void {
    const callbacks = this.events.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        try {
          cb(...args as never[]);
        } catch (e) {
          console.error('Event callback error:', e);
        }
      }
    }
  }

}

export class SpeechQueue extends SimpleEventEmitter {
  private queue: QueuedSegment[] = [];
  private synthesizing = 0;
  private readonly maxParallel = 2;
  private isProcessing = false;
  private ttsClient: TTSClient;
  private speechPlayer: SpeechPlayer;
  private browserSpeech: BrowserSpeech | null;
  private mode: 'auto' | 'server' | 'browser';
  /** §2C.24 — chaîne de voix (mode Auto) et statut serveur mis en cache. */
  private chain: VoiceChain | null = null;
  private statusPromise: Promise<ServerVoiceStatus | null> | null = null;
  private chainNotifier: ((text: string) => void) | null = null;
  private lastEngine: 'server' | 'browser' = 'server';
  /** §2C.26 — pause entre phrases et type de synchro reçu (diagnostic). */
  private sentencePauseMs = 250;
  /** §2C.26 — pause en cours après la fin d'un segment : le segment suivant attend le timer. */
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private inPause = false;
  private lastTimingType: string = 'none';
  private lastLevel: ChainLevel | null = null;
  private inputComplete = true;
  private queueEmptyEmitted = false;
  /** NEXORA-FIX2 §3.1 — génération : clear() invalide les lectures en cours. */
  private epoch = 0;
  private pendingBrowserAbort: AbortController | null = null;

  constructor(
    ttsClient: TTSClient,
    speechPlayer: SpeechPlayer,
    _audioClock: AudioClock,
    browserSpeech: BrowserSpeech | null = null,
    mode: 'auto' | 'server' | 'browser' = config.ttsMode
  ) {
    super();
    this.ttsClient = ttsClient;
    this.speechPlayer = speechPlayer;
    this.browserSpeech = browserSpeech;
    this.mode = ttsModeFromQuery(window.location.search, mode);
    this.speechPlayer.setOnSegmentEnd(() => this.onSpeechSegmentEnd());
  }

  enqueue(segment: Segment): void {
    if (!segment.text.trim()) return;
    this.queueEmptyEmitted = false;
    this.queue.push({ ...segment, state: 'pending', id: Date.now() + Math.random() });
    this.process();
  }

  beginConversation(): void {
    this.inputComplete = false;
    this.queueEmptyEmitted = false;
  }

  completeConversation(): void {
    this.inputComplete = true;
    void this.process();
  }

  private async process(): Promise<void> {
    if (this.isProcessing || this.synthesizing >= this.maxParallel) return;

    const pending = this.queue.find(s => s.state === 'pending');
    if (!pending) {
      if (this.inputComplete && (this.queue.length === 0 || this.queue.every(s => s.state === 'done' || s.state === 'error')) && !this.queueEmptyEmitted) {
        this.queueEmptyEmitted = true;
        this.emit('queueEmpty');
      }
      return;
    }

    this.isProcessing = true;

    for (;;) {
      const pending = this.queue.find(s => s.state === 'pending');
      if (!pending || this.synthesizing >= this.maxParallel) break;

      pending.state = 'synthesizing';
      this.synthesizing++;
      const abort = new AbortController();
      pending.abort = abort;
      // §2C.24 / TTS.2 — niveau de la chaîne pour cette phrase : les niveaux déjà essayés pour cette
      // phrase sont écartés (repli par phrase), les niveaux en pause aussi.
      pending.tried ??= new Set<ChainLevel>();
      const level = await this.currentLevel(pending.tried);
      pending.level = level;
      this.lastLevel = level;

      if (level === null || isBrowserLevel(level)) {
        pending.engine = 'browser';
        this.lastEngine = 'browser';
        pending.state = 'ready';
        this.synthesizing--;
        this.playReady();
        continue;
      }

      pending.engine = 'server';
      this.lastEngine = 'server';
      try {
        pending.result = await this.synthesizeServer(pending.text, abort.signal, level);
        // §2C.26 — type de synchronisation réellement reçu (alignement par caractère = visèmes).
        this.lastTimingType = pending.result?.timing?.type ?? 'none';
        this.handleChainSuccess(level);
        pending.state = 'ready';
        this.synthesizing--;
        this.playReady();
      } catch (error) {
        this.synthesizing--;
        if (!abort.signal.aborted && level !== 'server') {
          // TTS.2 — échec d'un niveau serveur : niveau suivant pour cette seule phrase.
          this.handleChainFailure(level, error as Error, pending.tried);
          pending.state = 'pending';
          continue;
        }
        const currentSegment = this.queue.find(s => s.state === 'synthesizing');
        if (currentSegment) {
          currentSegment.state = 'error';
          currentSegment.error = error as Error;
          this.emit('error', currentSegment, error as Error);
        }
        this.process();
        return;
      }
    }

    this.isProcessing = false;
  }

  /** §2C.24 — niveau courant de la chaîne (null = chaîne épuisée ; 'server' si aucun navigateur). */
  private async currentLevel(tried: ReadonlySet<ChainLevel>): Promise<ChainLevel | null> {
    const status = this.mode === 'auto' ? await this.loadStatus() : null;
    const voices = this.browserSpeech?.getVoices() ?? [];
    const levels = buildChain({
      mode: this.mode,
      manualVoice: this.browserSpeech?.getSelectedVoice() != null,
      status,
      hasNaturalVoice: pickNaturalFrenchFemale(voices) !== null,
      piperReady: false,
      browserAvailable: this.browserSpeech !== null,
    });
    if (!this.chain) this.chain = new VoiceChain(levels);
    else this.chain.refresh(levels);
    const current = this.chain.current(tried);
    if (current === null && this.browserSpeech === null) return 'server';
    return current;
  }

  /** §2C.24 — statut serveur (booléens et noms, jamais de clé), mis en cache ; réessayé après un échec. */
  private loadStatus(): Promise<ServerVoiceStatus | null> {
    if (!this.statusPromise) {
      this.statusPromise = fetch('/api/tts/status')
        .then((r) => r.json() as Promise<{ configured?: string; provider?: string; hasKey?: boolean; ready?: boolean; voice?: string | null }>)
        .then((s): ServerVoiceStatus => ({
          provider: s.provider ?? s.configured ?? 'mock',
          ready: typeof s.ready === 'boolean' ? s.ready : (s.configured !== 'mock' && s.hasKey === true),
          voice: s.voice ?? null,
        }))
        .catch(() => {
          this.statusPromise = null;
          return null;
        });
    }
    return this.statusPromise;
  }

  /** Appel serveur ; délai SERVER_FIRST_AUDIO_TIMEOUT_MS jusqu'au premier audio (repli si dépassé). */
  private async synthesizeServer(text: string, signal: AbortSignal, level: ChainLevel): Promise<ServerResult> {
    if (level === 'server') {
      return this.ttsClient.synthesize(text, undefined, signal, { failOnFallback: false });
    }
    const timeout = new AbortController();
    const onAbort = (): void => timeout.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => timeout.abort(), SERVER_FIRST_AUDIO_TIMEOUT_MS);
    try {
      return await this.ttsClient.synthesize(text, undefined, timeout.signal, { failOnFallback: true });
    } catch (error) {
      if (timeout.signal.aborted && !signal.aborted) {
        throw new Error(`délai dépassé : pas d'audio en ${SERVER_FIRST_AUDIO_TIMEOUT_MS / 1000} s`);
      }
      throw error;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }

  /** §2C.24 — journal console à chaque repli ; message discret dans le chat une seule fois. */
  private handleChainFailure(level: ChainLevel, error: Error, tried: Set<ChainLevel> = new Set()): void {
    const chain = this.chain;
    if (!chain) return;
    const outcome = chain.fail(level, tried);
    tried.add(level);
    const label = outcome.next ? CHAIN_LABELS[outcome.next] : null;
    console.warn(`[tts] ${CHAIN_LABELS[level]} indisponible (${error.message || 'erreur'}) : repli sur ${label ?? 'aucun niveau'} pour cette phrase`);
    if (outcome.paused) {
      console.warn(`[tts] ${CHAIN_LABELS[level]} mis en pause 5 min après 3 échecs d'affilée`);
    }
    if (chain.takeFirstNotice()) {
      this.chainNotifier?.(`Voix de secours : ${CHAIN_LABELS[level]} indisponible, ${label ? `repli sur ${label}` : 'lecture navigateur'} pour cette phrase.`);
    }
  }

  /** TTS.2 — succès d'un niveau serveur : si il revenait d'une pause, un message discret le signale. */
  private handleChainSuccess(level: ChainLevel | null): void {
    if (!this.chain || level === null || isBrowserLevel(level)) return;
    if (this.chain.succeed(level)) {
      this.chainNotifier?.(`Retour de la voix serveur : ${CHAIN_LABELS[level]} est de nouveau disponible.`);
    }
  }

  /** §2C.24 — message de repli affiché une fois dans le chat (ChatUI.addSystemMessage). */
  setChainNotifier(notify: ((text: string) => void) | null): void {
    this.chainNotifier = notify;
  }

  private async playReady(): Promise<void> {
    const ready = this.queue.find(s => s.state === 'ready');
    if (!ready) return;
    // §2C.26 — règle : début(N+1) = max(fin(N) + pause, prêt(N+1)). Pendant la pause, rien ne démarre :
    // le timer de fin de pause relance la file.
    if (this.inPause) return;
    
    const playing = this.queue.find(s => s.state === 'playing');
    if (playing) return;
    
    ready.state = 'playing';
    this.emit('segmentStart', ready);

    if (ready.engine === 'browser' && this.browserSpeech) {
      // §3.1 — signal dédié, avorté par clear() : voix coupée < 250 ms.
      const epoch = this.epoch;
      const abort = new AbortController();
      this.pendingBrowserAbort = abort;
      try {
        await this.browserSpeech.speak(ready, abort.signal, ready.level === 'edge-natural' ? 'natural' : 'local');
        this.pendingBrowserAbort = null;
        if (epoch !== this.epoch) return; // interrompu entre-temps : silence.
        this.onSpeechSegmentEnd();
      } catch (error) {
        this.pendingBrowserAbort = null;
        if (epoch !== this.epoch) return; // interruption volontaire : pas d'erreur.
        ready.state = 'error';
        this.emit('error', ready, error as Error);
        void this.playReady();
        void this.process();
      }
      return;
    }

    if (!ready.result) {
      ready.state = 'error';
      this.emit('error', ready, new Error('Segment audio sans résultat'));
      void this.playReady();
      void this.process();
      return;
    }
    
    try {
      await this.speechPlayer.schedule(ready as Segment & { result: NonNullable<Segment['result']> });
    } catch (error) {
      ready.state = 'error';
      this.emit('error', ready, error as Error);
      void this.playReady();
      void this.process();
    }
  }

  private onSpeechSegmentEnd(): void {
    const playing = this.queue.find(s => s.state === 'playing');
    if (!playing) return;
    playing.state = 'done';
    this.emit('segmentEnd', playing);
    // §2C.26 — pause entre deux phrases (sentencePauseMs) avant la suivante ; la phrase suivante
    // démarre sa propre synchro (visèmes relatifs au début de sa lecture), le retour au repos est inchangé.
    this.startPause();
  }

  /** §2C.26 — démarre la pause ; le segment suivant ne démarre qu'à la fin de la pause (ou plus tard si prêt après). */
  private startPause(): void {
    this.clearPause();
    this.inPause = true;
    this.pauseTimer = setTimeout(() => {
      this.pauseTimer = null;
      this.inPause = false;
      void this.playReady();
      void this.process();
    }, this.sentencePauseMs);
  }

  /** Annule une pause en cours (arrêt, interruption) : aucun timer orphelin. */
  private clearPause(): void {
    if (this.pauseTimer !== null) {
      clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    this.inPause = false;
  }

  /** §2C.26 — pause entre phrases (ms). 0 = comportement d'avant. */
  setSentencePauseMs(ms: number): void {
    this.sentencePauseMs = Number.isFinite(ms) && ms >= 0 ? ms : 0;
  }

  clear(): void {
    // §3.1 — invalide la lecture navigateur en cours (cancel immédiat).
    this.epoch++;
    this.clearPause();
    this.pendingBrowserAbort?.abort();
    this.pendingBrowserAbort = null;
    for (const segment of this.queue) {
      if (segment.state === 'synthesizing' && segment.abort) {
        segment.abort.abort();
      }
    }
    this.queue = [];
    this.synthesizing = 0;
    this.isProcessing = false;
    this.browserSpeech?.clear();
  }

  getDebugInfo(): Record<string, unknown> {
    if (this.lastEngine === 'browser' && this.browserSpeech) return { ...this.browserSpeech.getDebugInfo(), chain: this.lastLevel };
    return { engine: 'server', lipSyncLevel: this.lastTimingType === 'chars' ? 'A-visèmes' : 'A-RMS', chain: this.lastLevel };
  }

  setMode(mode: 'auto' | 'server' | 'browser'): void {
    this.mode = mode;
    this.chain = null;
  }

  getLength(): number {
    return this.queue.length;
  }

  getState(): Segment[] {
    return [...this.queue];
  }
}