import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ConversationController,
  AssistantErrorEvent,
  SPOKEN_ERROR_RETRYABLE,
  SPOKEN_ERROR_REPHRASE,
} from './ConversationController.js';
import { ChatClient, ChatStreamError } from '../llm/ChatClient.js';
import { SpeechQueue } from '../audio/SpeechQueue.js';
import { SpeechPlayer } from '../audio/SpeechPlayer.js';
import { AudioClock } from '../audio/AudioClock.js';
import { TTSClient } from '../tts/TTSClient.js';
import { AvatarInterface } from '../ui/ChatUI.js';

describe('ConversationController - Error Handling', () => {
  let mockSpeechQueue: Partial<SpeechQueue> & { enqueue: ReturnType<typeof vi.fn>; completeConversation: ReturnType<typeof vi.fn>; beginConversation: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> };
  let mockSpeechPlayer: Partial<SpeechPlayer> & { stopAll: ReturnType<typeof vi.fn> };
  let mockAudioClock: Partial<AudioClock> & { resume: ReturnType<typeof vi.fn> };
  let mockTtsClient: Partial<TTSClient>;
  let mockChatClient: Partial<ChatClient>;
  let mockAvatar: AvatarInterface & { setState: ReturnType<typeof vi.fn>; setEmotion: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockSpeechQueue = {
      enqueue: vi.fn(),
      completeConversation: vi.fn(),
      beginConversation: vi.fn(),
      clear: vi.fn(),
      on: vi.fn(),
    } as any;

    mockSpeechPlayer = {
      stopAll: vi.fn(),
      setOnSegmentEnd: vi.fn(),
    } as any;

    mockAudioClock = {
      resume: vi.fn().mockResolvedValue(undefined),
    } as any;

    mockTtsClient = {} as any;

    mockAvatar = {
      setState: vi.fn(),
      setEmotion: vi.fn(),
    };
  });

  function createController(streamGenerator: () => AsyncGenerator<string, void, unknown>) {
    mockChatClient = {
      streamChat: vi.fn().mockImplementation(streamGenerator),
    } as any;

    const controller = new ConversationController(
      mockSpeechQueue as unknown as SpeechQueue,
      mockSpeechPlayer as unknown as SpeechPlayer,
      mockAudioClock as unknown as AudioClock,
      mockTtsClient as unknown as TTSClient,
      mockChatClient as unknown as ChatClient
    );
    controller.setAvatar(mockAvatar);
    return controller;
  }

  it('error without text: resets state to idle, emits assistantError, does NOT add to assistant history, enqueues spoken retryable for LLM_UNAVAILABLE', async () => {
    const errorGen = () => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            throw new ChatStreamError('LLM_UNAVAILABLE', 'Service indisponible');
          },
        };
      },
    }) as unknown as AsyncGenerator<string, void, unknown>;

    const controller = createController(errorGen);
    let emittedError: AssistantErrorEvent | null = null;
    controller.on('assistantError', (evt) => {
      emittedError = evt;
    });

    // send() ne doit pas rejeter
    await expect(controller.send('Coucou')).resolves.toBeUndefined();

    expect(mockAvatar.setState).toHaveBeenCalledWith('idle');
    expect(mockAvatar.setEmotion).toHaveBeenCalledWith('neutral', 0.5);

    expect(emittedError).toEqual({
      code: 'LLM_UNAVAILABLE',
      message: 'Service indisponible',
      retryable: true,
    });

    // Historique : l'utilisateur y est, mais pas l'assistant ni l'erreur
    const history = controller.getHistory();
    expect(history).toEqual([{ role: 'user', content: 'Coucou' }]);

    // Parole enqueuée
    expect(mockSpeechQueue.enqueue).toHaveBeenCalledTimes(1);
    expect(mockSpeechQueue.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ text: SPOKEN_ERROR_RETRYABLE })
    );
    expect(mockSpeechQueue.completeConversation).toHaveBeenCalled();
  });

  it('error without text: spoken rephrase for EMPTY_STREAM', async () => {
    const errorGen = () => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            throw new ChatStreamError('EMPTY_STREAM', "Je n'ai pas réussi à formuler de réponse");
          },
        };
      },
    }) as unknown as AsyncGenerator<string, void, unknown>;

    const controller = createController(errorGen);
    await controller.send('Question');

    expect(mockSpeechQueue.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ text: SPOKEN_ERROR_REPHRASE })
    );
  });

  it('error without text: NO speech spoken for LLM_AUTH, direct idle state', async () => {
    const errorGen = () => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            throw new ChatStreamError('LLM_AUTH', 'Authentification requise');
          },
        };
      },
    }) as unknown as AsyncGenerator<string, void, unknown>;

    const controller = createController(errorGen);
    let emittedError: AssistantErrorEvent | null = null;
    controller.on('assistantError', (evt) => {
      emittedError = evt;
    });

    await controller.send('Hello');

    expect(mockAvatar.setState).toHaveBeenCalledWith('idle');
    expect(emittedError).toEqual({
      code: 'LLM_AUTH',
      message: 'Authentification requise',
      retryable: false,
    });

    // Rien n'est enqueué dans la parole
    expect(mockSpeechQueue.enqueue).not.toHaveBeenCalled();
    // completeConversation est appelé pour que la queue sache que l'entrée est finie
    expect(mockSpeechQueue.completeConversation).toHaveBeenCalled();
  });

  it('error after partial text: speech already started completes normally, error is NOT spoken', async () => {
    const partialGen = async function* () {
      yield 'Voici un début de phrase. ';
      throw new ChatStreamError('LLM_TIMEOUT', 'Délai dépassé');
    };

    const controller = createController(partialGen);
    let emittedError: AssistantErrorEvent | undefined;
    controller.on('assistantError', (evt) => {
      emittedError = evt;
    });

    await controller.send('Suite');

    expect(emittedError?.code).toBe('LLM_TIMEOUT');

    // Le segment partiel a été enqueué
    expect(mockSpeechQueue.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Voici un début de phrase.' })
    );
    // Mais aucun segment d'erreur n'a été enqueué en plus !
    const calls = mockSpeechQueue.enqueue.mock.calls;
    const spokenErrorCalls = calls.filter((c) =>
      c[0].text.includes("Désolée, j'ai un petit souci")
    );
    expect(spokenErrorCalls.length).toBe(0);

    // Et le texte partiel n'est pas dans l'historique assistant
    const history = controller.getHistory();
    expect(history.find((h) => h.role === 'assistant')).toBeUndefined();
  });

  it('AbortError follows standard interrupted flow unchanged', async () => {
    const abortGen = () => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            const err = new DOMException('The operation was aborted', 'AbortError');
            throw err;
          },
        };
      },
    }) as unknown as AsyncGenerator<string, void, unknown>;

    const controller = createController(abortGen);
    let interruptedEmitted = false;
    let assistantErrorEmitted = false;

    controller.on('interrupted', () => {
      interruptedEmitted = true;
    });
    controller.on('assistantError', () => {
      assistantErrorEmitted = true;
    });

    await controller.send('Test');

    expect(interruptedEmitted).toBe(true);
    expect(assistantErrorEmitted).toBe(false);
  });

  it('VALIDATION_ERROR: user message is removed from history, not resent next time; other error codes keep user message', async () => {
    const validationErrorGen = () => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            throw new ChatStreamError('VALIDATION_ERROR', 'Ton message est trop long ou invalide.');
          },
        };
      },
    }) as unknown as AsyncGenerator<string, void, unknown>;

    const controller = createController(validationErrorGen);

    // 1er envoi avec VALIDATION_ERROR
    await controller.send('Message invalide');
    // Le message fautif doit avoir été retiré de l'historique
    expect(controller.getHistory()).toEqual([]);

    // 2e envoi avec succès
    const successGen = async function* () {
      yield 'Réponse valide';
    };
    (mockChatClient.streamChat as any).mockImplementation(successGen);

    await controller.send('Nouveau message');
    // L'historique ne contient QUE le nouveau message et la réponse, l'ancien message n'est pas réapparu
    expect(controller.getHistory()).toEqual([
      { role: 'user', content: 'Nouveau message' },
      { role: 'assistant', content: 'Réponse valide' },
    ]);

    // Test autre code : LLM_TIMEOUT garde le message utilisateur
    const timeoutGen = () => ({
      [Symbol.asyncIterator]() {
        return {
          async next() {
            throw new ChatStreamError('LLM_TIMEOUT', 'Timeout');
          },
        };
      },
    }) as unknown as AsyncGenerator<string, void, unknown>;
    (mockChatClient.streamChat as any).mockImplementation(timeoutGen);

    await controller.send('Message timeout');
    const history = controller.getHistory();
    expect(history.some((h) => h.role === 'user' && h.content === 'Message timeout')).toBe(true);
  });

  it('interruption in mid-stream leaves no dangling text buffer for the next send() (D4)', async () => {
    // Premier flux interrompu en plein milieu d'une phrase non terminée
    const interruptedGen = async function* () {
      yield 'Deuxième phrase en cours sans point final';
      // Simule l'interruption
      throw new DOMException('The operation was aborted', 'AbortError');
    };

    const controller = createController(interruptedGen);
    await controller.send('Premier envoi');

    // Réinitialiser les mocks de speechQueue pour vérifier les segments du prochain envoi
    mockSpeechQueue.enqueue.mockClear();

    // Deuxième flux avec nouvelle phrase
    const secondGen = async function* () {
      yield 'Une boucle for en TypeScript.';
    };
    (mockChatClient.streamChat as any).mockImplementation(secondGen);

    await controller.send('Deuxième envoi');

    // Vérifier les segments enqueués lors du deuxième envoi :
    // La première phrase NE DOIT PAS être précédée de "Deuxième phrase en cours sans point final"
    const calls = mockSpeechQueue.enqueue.mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    const firstEnqueuedText = calls[0][0].text;
    expect(firstEnqueuedText).toBe('Une boucle for en TypeScript.');
    expect(firstEnqueuedText).not.toContain('Deuxième phrase en cours sans point final');
  });
});
