import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ChatClient, ChatStreamError } from './ChatClient.js';
import { config } from '../config.js';

describe('ChatClient - Error Handling and Timeouts', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    vi.useFakeTimers();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function createStreamResponse(chunks: string[], status = 200, ok = true): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(encoder.encode(chunk));
        }
        controller.close();
      },
    });

    return {
      ok,
      status,
      body: stream,
      json: async () => ({}),
    } as unknown as Response;
  }

  it('yields partial text before error chunk, then throws ChatStreamError', async () => {
    const ssePayload = [
      'data: {"content":"Bonjour "}\n\n',
      'data: {"type":"error","code":"LLM_UNAVAILABLE","error":"Service indisponible"}\n\n',
    ];

    globalThis.fetch = vi.fn().mockResolvedValue(createStreamResponse(ssePayload));

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Salut' }]);

    const yielded: string[] = [];
    let caughtError: unknown = null;

    try {
      for await (const chunk of generator) {
        yielded.push(chunk);
      }
    } catch (err) {
      caughtError = err;
    }

    expect(yielded).toEqual(['Bonjour ']);
    expect(caughtError).toBeInstanceOf(ChatStreamError);
    const streamErr = caughtError as ChatStreamError;
    expect(streamErr.code).toBe('LLM_UNAVAILABLE');
    expect(streamErr.message).toBe('Service indisponible');
    expect(streamErr.retryable).toBe(true);
  });

  it('falls back to default error message if error message in SSE chunk is missing or empty', async () => {
    const ssePayload = [
      'data: {"type":"error","code":"LLM_STREAM_ERROR"}\n\n',
    ];

    globalThis.fetch = vi.fn().mockResolvedValue(createStreamResponse(ssePayload));

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    await expect(async () => {
      while (!(await generator.next()).done) {
        // no-op
      }
    }).rejects.toThrow('Le tuteur est momentanément indisponible.');
  });

  it('handles HTTP 400 with VALIDATION_ERROR', async () => {
    const errorBody = {
      code: 'VALIDATION_ERROR',
      error: 'Payload validation error',
      issues: [{ path: 'messages', message: 'Trop long' }],
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => errorBody,
    } as unknown as Response);

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    let caughtError: unknown = null;
    try {
      while (!(await generator.next()).done) {
        // no-op
      }
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    const streamErr = caughtError as ChatStreamError;
    expect(streamErr.code).toBe('VALIDATION_ERROR');
    expect(streamErr.message).toBe('Ton message est trop long ou invalide.');
    expect(streamErr.retryable).toBe(false);
  });

  it('handles HTTP 500 with unreadable/non-json body as HTTP_500', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => {
        throw new Error('Not JSON');
      },
    } as unknown as Response);

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    let caughtError: unknown = null;
    try {
      while (!(await generator.next()).done) {
        // no-op
      }
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    const streamErr = caughtError as ChatStreamError;
    expect(streamErr.code).toBe('HTTP_500');
    expect(streamErr.message).toBe('Le serveur a rencontré un problème.');
    expect(streamErr.retryable).toBe(false);
  });

  it('translates fetch rejection into NETWORK ChatStreamError', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    let caughtError: unknown = null;
    try {
      while (!(await generator.next()).done) {
        // no-op
      }
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    const streamErr = caughtError as ChatStreamError;
    expect(streamErr.code).toBe('NETWORK');
    expect(streamErr.message).toBe('Impossible de joindre le serveur.');
    expect(streamErr.retryable).toBe(true);
  });

  it('triggers CLIENT_TIMEOUT when first token takes too long', async () => {
    // Simule un fetch qui ne résout jamais (timeout premier token dès l'appel)
    globalThis.fetch = vi.fn().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });
    });

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    let caughtError: unknown = null;
    const iterationPromise = (async () => {
      try {
        while (!(await generator.next()).done) {
          // no-op
        }
      } catch (err) {
        caughtError = err;
      }
    })();

    // Avancer le temps au-delà du délai 1er token
    await vi.advanceTimersByTimeAsync(config.chatFirstTokenTimeoutMs + 50);
    await iterationPromise;

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    const streamErr = caughtError as ChatStreamError;
    expect(streamErr.code).toBe('CLIENT_TIMEOUT');
    expect(streamErr.message).toBe('Le tuteur met trop de temps à répondre. Réessaie dans un instant.');
    expect(streamErr.retryable).toBe(true);
  });

  it('triggers CLIENT_TIMEOUT on idle timeout after first token', async () => {
    const encoder = new TextEncoder();
    let readCount = 0;

    const mockReader = {
      read: vi.fn().mockImplementation(async () => {
        readCount++;
        if (readCount === 1) {
          return { done: false, value: encoder.encode('data: {"content":"Premier token"}\n\n') };
        }
        // Attente infinie (simule l'inactivité du serveur)
        return new Promise<ReadableStreamReadResult<Uint8Array>>((_resolve) => {});
      }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn(),
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        getReader: () => mockReader,
      },
    } as unknown as Response);

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    const yielded: string[] = [];
    let caughtError: unknown = null;

    const iterationPromise = (async () => {
      try {
        for await (const chunk of generator) {
          yielded.push(chunk);
        }
      } catch (err) {
        caughtError = err;
      }
    })();

    // Laisser passer un peu de temps pour traiter le premier token
    await vi.advanceTimersByTimeAsync(10);
    expect(yielded).toEqual(['Premier token']);

    // Maintenant on avance le temps au-delà du délai d'inactivité (15s)
    await vi.advanceTimersByTimeAsync(config.chatIdleTimeoutMs + 50);
    await iterationPromise;

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    const streamErr = caughtError as ChatStreamError;
    expect(streamErr.code).toBe('CLIENT_TIMEOUT');
    expect(streamErr.retryable).toBe(true);
  });

  it('preserves normal stream without errors', async () => {
    const ssePayload = [
      'data: {"content":"Bonjour"}\n\n',
      'data: {"content":" monde"}\n\n',
      'data: [DONE]\n\n',
    ];

    globalThis.fetch = vi.fn().mockResolvedValue(createStreamResponse(ssePayload));

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    const chunks: string[] = [];
    for await (const chunk of generator) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual(['Bonjour', ' monde']);
  });

  it('caller abort remains AbortError and never ChatStreamError', async () => {
    const callerAbort = new AbortController();

    globalThis.fetch = vi.fn().mockImplementation((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted', 'AbortError'));
        });
      });
    });

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }], callerAbort.signal);

    const iterationPromise = (async () => {
      while (!(await generator.next()).done) {
        // no-op
      }
    })();

    callerAbort.abort();

    let caughtError: unknown = null;
    try {
      await iterationPromise;
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).not.toBeInstanceOf(ChatStreamError);
    expect((caughtError as Error).name).toBe('AbortError');
  });

  it('throws EMPTY_STREAM if stream ends with [DONE] but no text was ever received', async () => {
    const ssePayload = ['data: [DONE]\n\n'];

    globalThis.fetch = vi.fn().mockResolvedValue(createStreamResponse(ssePayload));

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    let caughtError: unknown = null;
    try {
      while (!(await generator.next()).done) {
        // no-op
      }
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    const streamErr = caughtError as ChatStreamError;
    expect(streamErr.code).toBe('EMPTY_STREAM');
    expect(streamErr.message).toBe("Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?");
    expect(streamErr.retryable).toBe(true);
  });

  it('cleans up all timers when stream finishes', async () => {
    const ssePayload = ['data: {"content":"OK"}\n\n', 'data: [DONE]\n\n'];
    globalThis.fetch = vi.fn().mockResolvedValue(createStreamResponse(ssePayload));

    const client = new ChatClient('/api');
    const gen = client.streamChat([]);
    while (!(await gen.next()).done) {
      // no-op
    }

    expect(vi.getTimerCount()).toBe(0);
  });

  it('sendMessage handles non-OK response', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({ code: 'VALIDATION_ERROR' }),
    } as unknown as Response);

    const client = new ChatClient('/api');
    await expect(client.sendMessage([])).rejects.toThrow('Ton message est trop long ou invalide.');
  });

  it('translates reader.read() TypeError in mid-stream into NETWORK ChatStreamError', async () => {
    let readCount = 0;
    const encoder = new TextEncoder();
    const mockReader = {
      read: vi.fn().mockImplementation(async () => {
        readCount++;
        if (readCount === 1) {
          return { done: false, value: encoder.encode('data: {"content":"Début"}\n\n') };
        }
        throw new TypeError('network error');
      }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn(),
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        getReader: () => mockReader,
      },
    } as unknown as Response);

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    const yielded: string[] = [];
    let caughtError: unknown = null;

    try {
      for await (const chunk of generator) {
        yielded.push(chunk);
      }
    } catch (err) {
      caughtError = err;
    }

    expect(yielded).toEqual(['Début']);
    expect(caughtError).toBeInstanceOf(ChatStreamError);
    expect((caughtError as ChatStreamError).code).toBe('NETWORK');
    expect((caughtError as ChatStreamError).message).toBe('Impossible de joindre le serveur.');
  });

  it('triggers CLIENT_TIMEOUT (not normal completion) when reader.cancel() resolves read() to done:true on idle timeout', async () => {
    const encoder = new TextEncoder();
    let isCancelled = false;
    let readCount = 0;

    const mockReader = {
      read: vi.fn().mockImplementation(async () => {
        readCount++;
        if (readCount === 1) {
          return { done: false, value: encoder.encode('data: {"content":"Premier token"}\n\n') };
        }
        if (isCancelled) {
          return { done: true, value: undefined };
        }
        // Attend indéfiniment jusqu'à l'annulation
        return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve) => {
          const checkCancel = setInterval(() => {
            if (isCancelled) {
              clearInterval(checkCancel);
              resolve({ done: true, value: undefined });
            }
          }, 10);
        });
      }),
      cancel: vi.fn().mockImplementation(async () => {
        isCancelled = true;
      }),
      releaseLock: vi.fn(),
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        getReader: () => mockReader,
      },
    } as unknown as Response);

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    const yielded: string[] = [];
    let caughtError: unknown = null;

    const iterationPromise = (async () => {
      try {
        for await (const chunk of generator) {
          yielded.push(chunk);
        }
      } catch (err) {
        caughtError = err;
      }
    })();

    await vi.advanceTimersByTimeAsync(10);
    expect(yielded).toEqual(['Premier token']);

    // Écoulement du délai d'inactivité
    await vi.advanceTimersByTimeAsync(config.chatIdleTimeoutMs + 50);
    await iterationPromise;

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    expect((caughtError as ChatStreamError).code).toBe('CLIENT_TIMEOUT');
  });

  it('triggers AbortError when reader.cancel() resolves read() to done:true on caller abort', async () => {
    const callerAbort = new AbortController();
    const encoder = new TextEncoder();
    let isCancelled = false;
    let readCount = 0;

    const mockReader = {
      read: vi.fn().mockImplementation(async () => {
        readCount++;
        if (readCount === 1) {
          return { done: false, value: encoder.encode('data: {"content":"Premier token"}\n\n') };
        }
        if (isCancelled) {
          return { done: true, value: undefined };
        }
        return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve) => {
          const checkCancel = setInterval(() => {
            if (isCancelled) {
              clearInterval(checkCancel);
              resolve({ done: true, value: undefined });
            }
          }, 10);
        });
      }),
      cancel: vi.fn().mockImplementation(async () => {
        isCancelled = true;
      }),
      releaseLock: vi.fn(),
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        getReader: () => mockReader,
      },
    } as unknown as Response);

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }], callerAbort.signal);

    const yielded: string[] = [];
    let caughtError: unknown = null;

    const iterationPromise = (async () => {
      try {
        for await (const chunk of generator) {
          yielded.push(chunk);
        }
      } catch (err) {
        caughtError = err;
      }
    })();

    await vi.advanceTimersByTimeAsync(10);
    expect(yielded).toEqual(['Premier token']);

    callerAbort.abort();
    await vi.advanceTimersByTimeAsync(20);
    await iterationPromise;

    expect(caughtError).not.toBeInstanceOf(ChatStreamError);
    expect((caughtError as Error).name).toBe('AbortError');
  });

  it('triggers CLIENT_TIMEOUT (not EMPTY_STREAM) when headers are received but body yields no chunks before timeout', async () => {
    const mockReader = {
      read: vi.fn().mockImplementation(async () => {
        // En attente infinie dès le premier chunk
        return new Promise<ReadableStreamReadResult<Uint8Array>>((_resolve) => {});
      }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn(),
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      body: {
        getReader: () => mockReader,
      },
    } as unknown as Response);

    const client = new ChatClient('/api');
    const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

    let caughtError: unknown = null;
    const iterationPromise = (async () => {
      try {
        while (!(await generator.next()).done) {
          // no-op
        }
      } catch (err) {
        caughtError = err;
      }
    })();

    await vi.advanceTimersByTimeAsync(config.chatFirstTokenTimeoutMs + 50);
    await iterationPromise;

    expect(caughtError).toBeInstanceOf(ChatStreamError);
    expect((caughtError as ChatStreamError).code).toBe('CLIENT_TIMEOUT');
  });

  it('maintains a single abort listener count across 50 read chunks without unhandled rejections', async () => {
    const encoder = new TextEncoder();
    let readCount = 0;

    const mockReader = {
      read: vi.fn().mockImplementation(async () => {
        readCount++;
        if (readCount <= 50) {
          return { done: false, value: encoder.encode(`data: {"content":"chunk ${readCount} "}\n\n`) };
        }
        return new Promise<ReadableStreamReadResult<Uint8Array>>((_resolve) => {});
      }),
      cancel: vi.fn().mockResolvedValue(undefined),
      releaseLock: vi.fn(),
    };

    let addEventListenerCallCount = 0;
    const realAbortController = globalThis.AbortController;
    const mockAbortController = vi.fn().mockImplementation(() => {
      const ac = new realAbortController();
      const origAddEventListener = ac.signal.addEventListener.bind(ac.signal);
      ac.signal.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: any) => {
        if (type === 'abort') {
          addEventListenerCallCount++;
        }
        return origAddEventListener(type, listener, options);
      }) as any;
      return ac;
    });
    globalThis.AbortController = mockAbortController as any;

    try {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        body: {
          getReader: () => mockReader,
        },
      } as unknown as Response);

      const client = new ChatClient('/api');
      const generator = client.streamChat([{ role: 'user', content: 'Test' }]);

      const yielded: string[] = [];
      const iterationPromise = (async () => {
        try {
          for await (const chunk of generator) {
            yielded.push(chunk);
          }
        } catch {
          // no-op
        }
      })();

      // 50 chunks lus
      await vi.advanceTimersByTimeAsync(100);
      expect(yielded.length).toBe(50);
      // Un seul écouteur 'abort' attaché au signal interne sur toute la lecture !
      expect(addEventListenerCallCount).toBe(1);

      // Timeout après 50 chunks
      await vi.advanceTimersByTimeAsync(config.chatIdleTimeoutMs + 50);
      await iterationPromise;
    } finally {
      globalThis.AbortController = realAbortController;
    }
  });
});
