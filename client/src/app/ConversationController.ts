import { TagParser } from '../llm/TagParser.js';
import { SentenceSplitter } from '../llm/SentenceSplitter.js';
import { SegmentBuilder } from './SegmentBuilder.js';
import { SpeechQueue } from '../audio/SpeechQueue.js';
import { SpeechPlayer } from '../audio/SpeechPlayer.js';
import { AudioClock } from '../audio/AudioClock.js';
import { ChatClient, ChatStreamError } from '../llm/ChatClient.js';
import { TTSClient } from '../tts/TTSClient.js';
import { Segment } from './types.js';
import { AvatarInterface } from '../ui/ChatUI.js';
import { config } from '../config.js';
import { BoardParser, type BoardBlock } from '../board/boardBlock.js';
import type { TutorExerciseContext } from '../exercises/types.js';
import { BoardSchedule } from '../board/boardSchedule.js';
import { boardRows } from '../board/boardLayout.js';

export const SPOKEN_ERROR_RETRYABLE = "Désolée, j'ai un petit souci. Réessaie dans un instant.";
export const SPOKEN_ERROR_REPHRASE = "Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?";

const SPOKEN_ERROR_CODES = new Set([
  'LLM_TIMEOUT',
  'LLM_UNAVAILABLE',
  'LLM_RATE_LIMITED',
  'LLM_EMPTY_RESPONSE',
  'LLM_STREAM_ERROR',
  'CLIENT_TIMEOUT',
  'NETWORK',
  'EMPTY_STREAM',
]);

type ConversationError = Error | { segment: Segment; error: Error };
type EventCallback = (data?: unknown) => void;

export interface AssistantErrorEvent {
  code: string;
  message: string;
  retryable: boolean;
}

interface ConversationEvents {
  userMessage: string;
  assistantText: string;
  segmentStart: Segment;
  segmentEnd: Segment;
  firstSound: { latencyMs: number };
  queueEmpty: undefined;
  error: ConversationError;
  assistantError: AssistantErrorEvent;
  interrupted: undefined;
  /** VOIX.1 — un bloc tableau arrive dans la réponse (rowCount = lignes à écrire). */
  board: { block: BoardBlock; rowCount: number };
  /** VOIX.1 — la ligne `index` du tableau doit être écrite maintenant. */
  boardRow: { index: number };
}

export class ConversationController {
  private speechQueue: SpeechQueue;
  private speechPlayer: SpeechPlayer;
  private audioClock: AudioClock;
  private chatClient: ChatClient;
  private tagParser: TagParser;
  private sentenceSplitter: SentenceSplitter;
  private segmentBuilder: SegmentBuilder;
  private boardParser = new BoardParser();
  private boardSchedule = new BoardSchedule();
  /** Texte parlé de la réponse en cours (sans les blocs tableau). */
  private turnText = '';
  private currentAvatar: AvatarInterface | null = null;
  private sendTime = 0;
  private firstSoundTime: number | null = null;
  // C5 LOT 2C — instrumentation latence : 1er token SSE, fin totale.
  private firstTokenTime: number | null = null;
  private queueEmptyTime: number | null = null;
  // NEXORA-FIX2 §3.2 — latences réelles : 1re phrase, passage speaking, demande d'arrêt.
  private firstSentenceTime: number | null = null;
  private speakingTime: number | null = null;
  private stopRequestTime: number | null = null;
  private lastInterruptMs: number | null = null;
  private streaming = false;
  private eventCallbacks: Map<keyof ConversationEvents, EventCallback[]> = new Map();
  private abortController: AbortController | null = null;
  private history: Array<{ role: 'user' | 'assistant'; content: string }> = [];

  getHistory(): Array<{ role: 'user' | 'assistant'; content: string }> {
    return [...this.history];
  }

  clearHistory(): void {
    this.history = [];
  }

  constructor(
    speechQueue: SpeechQueue,
    speechPlayer: SpeechPlayer,
    audioClock: AudioClock,
    _ttsClient: TTSClient,
    chatClient: ChatClient
  ) {
    this.speechQueue = speechQueue;
    this.speechPlayer = speechPlayer;
    this.audioClock = audioClock;
    this.chatClient = chatClient;

    this.tagParser = new TagParser();
    this.sentenceSplitter = new SentenceSplitter();
    this.segmentBuilder = new SegmentBuilder();

    this.speechQueue.on('segmentStart', (segment) => this.onSegmentStart(segment));
    this.speechQueue.on('segmentEnd', (segment) => this.onSegmentEnd(segment));
    this.speechQueue.on('queueEmpty', () => this.onQueueEmpty());
    this.speechQueue.on('error', (segment, error) => this.onError(segment, error));

  }

  setAvatar(avatar: AvatarInterface): void {
    this.currentAvatar = avatar;
  }

  async send(text: string, exerciseContext?: TutorExerciseContext): Promise<void> {
    await this.audioClock.resume();

    // NEXORA-FIX2 §3.1 — envoyer pendant la parole coupe d'abord l'ancienne
    // voix (cancel synchrone < 250 ms) : jamais « thinking » avec voix restante.
    this.interrupt();

    this.sendTime = performance.now();
    this.firstSoundTime = null;
    this.firstTokenTime = null;
    this.queueEmptyTime = null;
    this.firstSentenceTime = null;
    this.speakingTime = null;
    this.boardSchedule.reset();
    this.boardParser = new BoardParser();
    this.turnText = '';
    performance.mark('c5:llm-envoi');

    this.history.push({ role: 'user', content: text });
    if (this.history.length > config.maxHistoryMessages) {
      this.history = this.history.slice(-config.maxHistoryMessages);
    }

    this.emit('userMessage', text);

    if (this.currentAvatar) {
      this.currentAvatar.setState('thinking');
    }

    this.abortController = new AbortController();
    this.speechQueue.beginConversation();

    let assistantText = '';
    try {
      this.streaming = true;
      for await (const chunk of this.chatClient.streamChat(this.history, this.abortController.signal, exerciseContext)) {
        if (this.abortController.signal.aborted) break;
        if (this.firstTokenTime === null) {
          this.firstTokenTime = performance.now();
          performance.mark('c5:llm-premier-token');
        }

        this.consumeChunk(chunk);
        assistantText = this.turnText;
      }

      this.flushRemaining();
      assistantText = this.turnText;
      this.speechQueue.completeConversation();

      if (assistantText.trim()) {
        this.history.push({ role: 'assistant', content: assistantText.trim() });
        if (this.history.length > config.maxHistoryMessages) {
          this.history = this.history.slice(-config.maxHistoryMessages);
        }
      }

    } catch (error) {
      if (error instanceof ChatStreamError) {
        // D3 : sur VALIDATION_ERROR, retirer le message utilisateur qui vient d'échouer
        if (error.code === 'VALIDATION_ERROR') {
          const lastIndex = this.history.length - 1;
          if (lastIndex >= 0 && this.history[lastIndex].role === 'user' && this.history[lastIndex].content === text) {
            this.history.pop();
          }
        }

        if (this.currentAvatar) {
          this.currentAvatar.setState('idle');
          this.currentAvatar.setEmotion('neutral', 0.5);
        }

        this.emit('assistantError', {
          code: error.code,
          message: error.message,
          retryable: error.retryable,
        });

        if (assistantText.trim().length > 0) {
          // b) Texte partiel déjà reçu : on laisse la parole déjà lancée se terminer normalement
          // Le texte partiel n'est pas ajouté à l'historique
          this.flushRemaining();
          this.speechQueue.completeConversation();
        } else {
          // c) Aucun texte reçu
          if (SPOKEN_ERROR_CODES.has(error.code)) {
            const spokenText =
              error.code === 'EMPTY_STREAM' || error.code === 'LLM_EMPTY_RESPONSE'
                ? SPOKEN_ERROR_REPHRASE
                : SPOKEN_ERROR_RETRYABLE;
            this.enqueueSegment({ text: spokenText, tags: [] });
            this.speechQueue.completeConversation();
          } else {
            // Non prononcé (LLM_AUTH, LLM_NOT_CONFIGURED, VALIDATION_ERROR, HTTP_*) :
            // direct idle, sans rien enqueue
            this.speechQueue.completeConversation();
          }
        }
      } else if ((error as Error).name === 'AbortError') {
        this.tagParser = new TagParser();
        this.sentenceSplitter = new SentenceSplitter();
        this.segmentBuilder = new SegmentBuilder();
        this.emit('interrupted');
      } else {
        this.tagParser = new TagParser();
        this.sentenceSplitter = new SentenceSplitter();
        this.segmentBuilder = new SegmentBuilder();
        this.emit('error', error instanceof Error ? error : new Error(String(error)));
      }
    } finally {
      this.streaming = false;
      this.abortController = null;
    }
  }

  /** VOIX.1 — un morceau du flux : blocs tableau retirés, le reste suit le pipeline voix/balises. */
  private consumeChunk(chunk: string): void {
    for (const bev of this.boardParser.write(chunk)) {
      if (bev.type === 'board') this.onBoard(bev.block);
      else this.consumeText(bev.value);
    }
  }

  private consumeText(text: string): void {
    for (const event of this.tagParser.write(text)) {
      if (event.type === 'text') {
        this.turnText += event.value;
        this.emit('assistantText', event.value);
        const sentences = this.sentenceSplitter.write(event.value);
        for (const sentence of sentences) {
          const segment = this.segmentBuilder.build(sentence);
          this.enqueueSegment(segment);
        }
      } else if (event.type === 'tag') {
        this.segmentBuilder.addTag(event);
      }
    }
  }

  /** Bloc tableau reçu : affiché (fondu), puis lignes déjà couvertes par des phrases commencées. */
  private onBoard(block: BoardBlock): void {
    const rowCount = boardRows(block).length;
    this.emit('board', { block, rowCount });
    this.revealRows(this.boardSchedule.setRows(rowCount));
  }

  private revealRows(indices: number[]): void {
    for (const index of indices) this.emit('boardRow', { index });
  }

  private flushRemaining(): void {
    // Fin de flux : un éventuel texte en attente du filtre tableau passe dans le pipeline voix.
    for (const bev of this.boardParser.flush()) {
      if (bev.type === 'text') this.consumeText(bev.value);
    }
    const remainingTags = this.tagParser.flush();
    for (const event of remainingTags) {
      if (event.type === 'text') {
        const sentences = this.sentenceSplitter.write(event.value);
        for (const sentence of sentences) {
          const segment = this.segmentBuilder.build(sentence);
          this.enqueueSegment(segment);
        }
      }
    }

    const remainingSentence = this.sentenceSplitter.flush();
    if (remainingSentence) {
      const segment = this.segmentBuilder.build(remainingSentence);
      this.enqueueSegment(segment);
    }

    const remainingSegments = this.segmentBuilder.flush();
    for (const segment of remainingSegments) {
      if (!segment.text.trim()) {
        // Balises orphelines (fin de flux) : pas de voix, geste/émotion directs.
        this.applySegmentTags(segment.tags);
        continue;
      }
      this.enqueueSegment(segment);
    }
  }

  private enqueueSegment(segment: Pick<Segment, 'text' | 'tags'>): void {
    if (!segment.text.trim()) return;
    // §3.2 — 1re phrase prête (avant synthèse/lecture).
    if (this.firstSentenceTime === null) {
      this.firstSentenceTime = performance.now();
      performance.mark('c5:premiere-phrase');
    }
    this.speechQueue.enqueue({
      id: Date.now() + Math.random(),
      text: segment.text,
      tags: segment.tags,
      state: 'pending'
    });
  }

  private onSegmentStart(segment: Segment): void {
    if (this.firstSoundTime === null) {
      this.firstSoundTime = performance.now();
      this.emit('firstSound', { latencyMs: this.firstSoundTime! - this.sendTime });
    }
    // §3.2 — passage à l'état speaking (1re audio).
    if (this.speakingTime === null) {
      this.speakingTime = performance.now();
      performance.mark('c5:speaking');
    }

    if (this.currentAvatar) {
      this.currentAvatar.setState('speaking');
      this.applySegmentTags(segment.tags ?? [], segment.text ?? '');
    }
    // VOIX.1 — une phrase commence : la ligne du tableau qui lui correspond apparaît.
    this.revealRows(this.boardSchedule.onSentenceStart());
    this.emit('segmentStart', segment);
  }

  /** NEXORA-FIX2 §2B.5 — point-board seulement si le texte parle du tableau. */
  private static readonly BOARD_TEXT_RE = /tableau|regarde|regardez|regarder|voici|board/i;

  /** Applique émotions + gestes d'un segment (voix ou orphelin de fin de flux). */
  private applySegmentTags(tags: Array<{ kind: string; value: string }>, text = ''): void {
    if (!this.currentAvatar || !tags || tags.length === 0) return;
    if (typeof window !== 'undefined') {
      const debug = new URLSearchParams(window.location.search).get('debug');
      const gestureTags = tags.filter((t) => t.kind === 'gesture').map((t) => t.value);
      if (gestureTags.length > 0 && (debug === 'gesture' || debug === '1')) {
        console.debug(`[gesture] balises reçues: ${gestureTags.join(', ')} (transmises à playGesture)`);
      }
    }
    // NEXORA-FINAL, étape 6.4 : sourire doux déjà intégré à la géométrie
    // (neutral = visage souriant) → pas de happy permanent, happy plafonné
    // à 0.5 par updateEmotion ; pendant la parole, expressions mesurées :
    // happy 0.15-0.35 (phrases positives), relaxed léger, surprised ≤ 0.3
    // (questions), sad ≤ 0.3 (excuses). Aucun enchaînement saccadé (fondu).
    const isQuestion = text.includes('?');
    const EMOTION_INTENSITY: Record<string, number> = {
      happy: 0.3,
      relaxed: 0.25,
      surprised: 0.3,
      sad: 0.3,
      angry: 0.4,
      neutral: 0.5,
    };
    let gesturePlayed = false;
    for (const tag of tags) {
      if (tag.kind === 'emotion') {
        let intensity = EMOTION_INTENSITY[tag.value] ?? 0.4;
        // Surprise/sur question : rester sous 0.3 même si le LLM insiste.
        if (isQuestion && (tag.value === 'surprised' || tag.value === 'happy')) {
          intensity = Math.min(intensity, 0.3);
        }
        this.currentAvatar.setEmotion(tag.value, intensity);
      } else if (tag.kind === 'gesture') {
        // NEXORA-FIX2 §2B.5 : au plus 1 geste par segment (le 1er) ; les
        // suivants sont ignorés (l'anti-collision 600 ms couvre le reste).
        if (gesturePlayed) continue;
        // point-board seulement si le texte parle du tableau (M5).
        if (
          (tag.value === 'point-board' || tag.value === 'present-board') &&
          !ConversationController.BOARD_TEXT_RE.test(text)
        ) {
          continue;
        }
        this.currentAvatar.playGesture?.(tag.value);
        gesturePlayed = true;
      }
    }
  }

  private onSegmentEnd(segment: Segment): void {
    this.emit('segmentEnd', segment);
  }

  private onQueueEmpty(): void {
    if (this.queueEmptyTime === null) {
      this.queueEmptyTime = performance.now();
      performance.mark('c5:parole-terminee');
    }
    // VOIX.1 — parole terminée : les lignes restantes du tableau apparaissent.
    this.revealRows(this.boardSchedule.flushAll());
    if (this.currentAvatar) {
      this.currentAvatar.setState('idle');
      this.currentAvatar.setEmotion('neutral', 0.5);
    }
    this.emit('queueEmpty');
  }

  private onError(segment: Segment, error: Error): void {
    this.emit('error', { segment, error });
  }

  interrupt(): void {
    // §3.2 — mesure arrêt -> silence commandé (cible <= 250 ms).
    const t0 = performance.now();
    this.stopRequestTime = t0;
    const wasStreaming = this.streaming || this.abortController !== null;
    if (this.abortController) {
      this.abortController.abort();
    }
    this.streaming = false;
    this.speechQueue.clear();
    this.speechPlayer.stopAll();
    // §3.1 — bouche fermée + mood rétabli, état cohérent.
    this.currentAvatar?.quietMouth?.();
    this.lastInterruptMs = performance.now() - t0;
    performance.mark('c5:arret');

    // D4 : Réinitialiser l'état des buffers pour qu'aucun résidu d'un flux interrompu en cours ne subsiste
    if (wasStreaming) {
      this.tagParser = new TagParser();
      this.sentenceSplitter = new SentenceSplitter();
      this.segmentBuilder = new SegmentBuilder();
      this.boardParser = new BoardParser();
      this.boardSchedule.reset();
    }

    this.emit('interrupted');
  }

  getMetrics() {
    return {
      firstSoundLatencyMs: this.firstSoundTime ? Math.round(this.firstSoundTime - this.sendTime) : null,
      // C5 LOT 2C — t_envoi→1er token SSE, t_envoi→fin de parole.
      firstTokenLatencyMs: this.firstTokenTime ? Math.round(this.firstTokenTime - this.sendTime) : null,
      totalLatencyMs: this.queueEmptyTime ? Math.round(this.queueEmptyTime - this.sendTime) : null,
      // NEXORA-FIX2 §3.2 — vraies valeurs (fini le codé en dur).
      firstSentenceLatencyMs: this.firstSentenceTime ? Math.round(this.firstSentenceTime - this.sendTime) : null,
      speakingLatencyMs: this.speakingTime ? Math.round(this.speakingTime - this.sendTime) : null,
      stopToSilenceMs: this.lastInterruptMs,
      msSinceStopRequest: this.stopRequestTime ? Math.round(performance.now() - this.stopRequestTime) : null,
      isStreaming: this.streaming,
      queueLength: this.speechQueue.getLength(),
      queueState: this.speechQueue.getState().map((s) => ({ id: s.id, state: s.state })),
    };
  }

  on<K extends keyof ConversationEvents>(event: K, callback: (data: ConversationEvents[K]) => void): void {
    const callbacks = this.eventCallbacks.get(event) ?? [];
    callbacks.push(callback as EventCallback);
    this.eventCallbacks.set(event, callbacks);
  }

  private emit<K extends keyof ConversationEvents>(event: K, data?: ConversationEvents[K]): void {
    const callbacks = this.eventCallbacks.get(event);
    if (callbacks) {
      for (const cb of callbacks) {
        try { cb(data); } catch (e) { console.error('Event callback error:', e); }
      }
    }
  }
}