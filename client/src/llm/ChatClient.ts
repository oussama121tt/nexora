import { config } from '../config.js';
import { getSessionId, SESSION_HEADER } from '../kt/session.js';

export const RETRYABLE_ERROR_CODES = new Set([
  'LLM_UNAVAILABLE',
  'LLM_TIMEOUT',
  'LLM_RATE_LIMITED',
  'LLM_EMPTY_RESPONSE',
  'LLM_STREAM_ERROR',
  'NETWORK',
  'CLIENT_TIMEOUT',
  'EMPTY_STREAM',
]);

export class ChatStreamError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'ChatStreamError';
    this.code = code;
    this.retryable = RETRYABLE_ERROR_CODES.has(code);
  }
}

export class ChatClient {
  private baseUrl: string;
  /** RAG.1 — événements hors texte du flux (sources des cours, citations). */
  onMeta: ((event: unknown) => void) | null = null;
  /** DEFI.1 — défi discuté (identifiant seulement : le serveur charge lui-même l'énoncé et le code). */
  context: { challenge_id?: string; practice_question_id?: string } = {};

  constructor(baseUrl: string = '/api') {
    this.baseUrl = baseUrl;
  }

  async *streamChat(
    messages: Array<{ role: string; content: string }> = [],
    signal?: AbortSignal
  ): AsyncGenerator<string, void, unknown> {
    const internalAbort = new AbortController();
    let clientTimeoutTriggered = false;

    // Chain internal abort controller to caller's signal
    const onCallerAbort = () => {
      internalAbort.abort();
    };

    if (signal) {
      if (signal.aborted) {
        throw new DOMException('The operation was aborted', 'AbortError');
      }
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    let timer: ReturnType<typeof setTimeout> | null = null;

    const clearActiveTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const armTimer = (delayMs: number) => {
      clearActiveTimer();
      timer = setTimeout(() => {
        clientTimeoutTriggered = true;
        internalAbort.abort();
      }, delayMs);
    };

    let response: Response;
    try {
      // 1er token timeout couvre l'attente initiale dès l'appel de fetch
      armTimer(config.chatFirstTokenTimeoutMs);

      try {
        response = await fetch(`${this.baseUrl}/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // NEXORA-KT — identifiant de session (inoffensif sans le switch kt=1)
            [SESSION_HEADER]: getSessionId(),
          },
          body: JSON.stringify({ messages, ...this.context }),
          signal: internalAbort.signal,
        });
      } catch (err: unknown) {
        if (clientTimeoutTriggered) {
          throw new ChatStreamError(
            'CLIENT_TIMEOUT',
            'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
          );
        }
        if (signal?.aborted) {
          throw new DOMException('The operation was aborted', 'AbortError');
        }
        throw new ChatStreamError('NETWORK', 'Impossible de joindre le serveur.');
      }

      if (!response.ok) {
        // Garder le minuteur armé jusqu'à la fin de la lecture du corps
        await this.handleHttpError(response, clientTimeoutTriggered, signal);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        throw new ChatStreamError(
          'EMPTY_STREAM',
          "Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?"
        );
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let receivedAnyText = false;

      // D2 : UNE seule promesse/écouteur d'abandon pour toute la durée de lecture du flux
      let onAbortCallback: (() => void) | null = null;
      const abortPromise = new Promise<never>((_, reject) => {
        onAbortCallback = () => {
          reader.cancel().catch(() => {});
          if (clientTimeoutTriggered) {
            reject(
              new ChatStreamError(
                'CLIENT_TIMEOUT',
                'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
              )
            );
          } else {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          }
        };
        internalAbort.signal.addEventListener('abort', onAbortCallback, { once: true });
      });
      // Attacher un catch vide pour éviter toute UnhandledRejection en sortie normale
      abortPromise.catch(() => {});

      try {
        while (true) {
          // Vérification immédiate avant tentative de lecture
          if (clientTimeoutTriggered) {
            reader.cancel().catch(() => {});
            throw new ChatStreamError(
              'CLIENT_TIMEOUT',
              'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
            );
          }
          if (signal?.aborted) {
            reader.cancel().catch(() => {});
            throw new DOMException('The operation was aborted', 'AbortError');
          }

          let readResult: ReadableStreamReadResult<Uint8Array>;
          try {
            readResult = await Promise.race([reader.read(), abortPromise]);
          } catch (readErr: unknown) {
            // D2 & D1 : vérification des drapeaux puis traduction des rejets en NETWORK
            if (clientTimeoutTriggered || readErr instanceof ChatStreamError) {
              throw readErr instanceof ChatStreamError
                ? readErr
                : new ChatStreamError(
                    'CLIENT_TIMEOUT',
                    'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
                  );
            }
            if (signal?.aborted || (readErr as Error)?.name === 'AbortError') {
              throw new DOMException('The operation was aborted', 'AbortError');
            }
            // D1 : Coupure en cours de lecture -> NETWORK
            throw new ChatStreamError('NETWORK', 'Impossible de joindre le serveur.');
          }

          // D2 c) Vérifier les drapeaux APRÈS chaque lecture, AVANT de traiter done ou value
          if (clientTimeoutTriggered) {
            reader.cancel().catch(() => {});
            throw new ChatStreamError(
              'CLIENT_TIMEOUT',
              'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
            );
          }
          if (signal?.aborted) {
            reader.cancel().catch(() => {});
            throw new DOMException('The operation was aborted', 'AbortError');
          }

          const { done, value } = readResult;
          if (done) break;

          // Chaque lecture de données réarme le délai d'inactivité
          armTimer(config.chatIdleTimeoutMs);

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6).trim();
              if (data === '[DONE]') {
                if (!receivedAnyText) {
                  throw new ChatStreamError(
                    'EMPTY_STREAM',
                    "Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?"
                  );
                }
                return;
              }

              try {
                const parsed = JSON.parse(data);
                // PERF.2 — « status » : étape du serveur avant le premier mot (recherche, rédaction).
                if (parsed.type === 'sources' || parsed.type === 'citations' || parsed.type === 'challenge' || parsed.type === 'status') {
                  this.onMeta?.(parsed);
                  continue;
                }
                if (parsed.type === 'error') {
                  const errorCode = typeof parsed.code === 'string' ? parsed.code : 'LLM_STREAM_ERROR';
                  const errorMessage =
                    typeof parsed.error === 'string' && parsed.error.trim().length > 0
                      ? parsed.error
                      : 'Le tuteur est momentanément indisponible.';
                  throw new ChatStreamError(errorCode, errorMessage);
                }

                if (parsed.content) {
                  receivedAnyText = true;
                  yield parsed.content;
                }
              } catch (parseErr) {
                if (parseErr instanceof ChatStreamError) {
                  throw parseErr;
                }
                // Ignore parse errors for partial chunks
              }
            }
          }
        }

        // Vérification finale des drapeaux après fin de boucle
        if (clientTimeoutTriggered) {
          throw new ChatStreamError(
            'CLIENT_TIMEOUT',
            'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
          );
        }
        if (signal?.aborted) {
          throw new DOMException('The operation was aborted', 'AbortError');
        }

        if (!receivedAnyText) {
          throw new ChatStreamError(
            'EMPTY_STREAM',
            "Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?"
          );
        }
      } finally {
        if (onAbortCallback) {
          internalAbort.signal.removeEventListener('abort', onAbortCallback);
        }
        reader.releaseLock();
      }
    } finally {
      clearActiveTimer();
      if (signal) {
        signal.removeEventListener('abort', onCallerAbort);
      }
    }
  }

  private async handleHttpError(
    response: Response,
    clientTimeoutTriggered = false,
    signal?: AbortSignal
  ): Promise<never> {
    let body: Record<string, unknown> | null = null;
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      if (clientTimeoutTriggered) {
        throw new ChatStreamError(
          'CLIENT_TIMEOUT',
          'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
        );
      }
      if (signal?.aborted) {
        throw new DOMException('The operation was aborted', 'AbortError');
      }
      // Ignorer si corps non JSON
    }

    if (clientTimeoutTriggered) {
      throw new ChatStreamError(
        'CLIENT_TIMEOUT',
        'Le tuteur met trop de temps à répondre. Réessaie dans un instant.'
      );
    }
    if (signal?.aborted) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }

    if (response.status === 400 && body?.code === 'VALIDATION_ERROR') {
      throw new ChatStreamError('VALIDATION_ERROR', 'Ton message est trop long ou invalide.');
    }

    throw new ChatStreamError(`HTTP_${response.status}`, 'Le serveur a rencontré un problème.');
  }

  async sendMessage(messages: Array<{ role: string; content: string }>): Promise<string> {
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ messages, ...this.context }),
      });
    } catch {
      throw new ChatStreamError('NETWORK', 'Impossible de joindre le serveur.');
    }

    if (!response.ok) {
      await this.handleHttpError(response);
    }

    const data = await response.json();
    return data.content || '';
  }
}