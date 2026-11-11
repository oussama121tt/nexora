// @vitest-environment jsdom
// §2C.26 — pause entre phrases : début(N+1) = max(fin(N) + pause, prêt(N+1)).
// Déterministe : faux timers, synthèses et fins de lecture pilotées à la main.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechQueue } from './SpeechQueue.js';
import type { Segment } from '../app/types.js';

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function segment(id: number, text: string): Segment {
  return { id, text, tags: [], state: 'pending' };
}

interface Harness {
  queue: SpeechQueue;
  /** Synthèses demandées, dans l'ordre ; à résoudre à la main. */
  synths: { text: string; d: Deferred<unknown> }[];
  /** Instants (ms simulées) où la lecture de chaque segment démarre. */
  starts: { text: string; at: number }[];
  /** Simule la fin de lecture du segment en cours (rappel du lecteur serveur). */
  endPlayback: () => void;
  /** Lectures qui échouent : texte concerné. */
  failing: Set<string>;
}

function build(): Harness {
  const synths: Harness['synths'] = [];
  const starts: Harness['starts'] = [];
  const failing = new Set<string>();
  let onEnd: (() => void) | null = null;

  const ttsClient = {
    synthesize: (text: string) => {
      const d = deferred<unknown>();
      synths.push({ text, d });
      return d.promise;
    },
    onFallback: () => undefined,
  };
  const speechPlayer = {
    setOnSegmentEnd: (cb: () => void) => {
      onEnd = cb;
    },
    schedule: (seg: Segment) => {
      starts.push({ text: seg.text, at: Date.now() });
      if (failing.has(seg.text)) return Promise.reject(new Error('lecture en échec'));
      return Promise.resolve();
    },
  };

  // Mode serveur : aucun appel de statut ni de voix navigateur.
  const queue = new SpeechQueue(ttsClient as never, speechPlayer as never, {} as never, null, 'server');
  return {
    queue,
    synths,
    starts,
    failing,
    endPlayback: () => {
      if (!onEnd) throw new Error('rappel de fin non enregistré');
      onEnd();
    },
  };
}

/** Laisse passer les microtâches et les timers échus à l'instant courant. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

describe('SpeechQueue — pause entre phrases (§2C.26) : règle de démarrage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('prêt pendant la pause : N+1 ne démarre pas avant fin(N) + 250 ms', async () => {
    const h = build();
    h.queue.beginConversation();
    h.queue.enqueue(segment(1, 'Premiere.'));
    h.queue.enqueue(segment(2, 'Deuxieme.'));
    h.queue.completeConversation();
    await settle();
    // Le segment 1 est prêt et démarre à t = 0 ; le segment 2 est encore en synthèse.
    h.synths[0].d.resolve({});
    await settle();
    expect(h.starts.map((s) => s.text)).toEqual(['Premiere.']);

    await vi.advanceTimersByTimeAsync(100);
    h.endPlayback(); // fin de lecture de 1 à t = 100
    // La synthèse de 2 arrive pendant la pause (t = 150).
    await vi.advanceTimersByTimeAsync(50);
    h.synths[1].d.resolve({});
    await settle();
    // Défaut actuel : 2 démarre ici, à t = 150 (la pause est ignorée).
    expect(h.starts.map((s) => s.text)).toEqual(['Premiere.']);

    await vi.advanceTimersByTimeAsync(200); // t = 350 = fin(1) + 250
    await settle();
    expect(h.starts).toHaveLength(2);
    expect(h.starts[1].at - 100).toBeGreaterThanOrEqual(250);
    expect(h.starts[1].at).toBe(350);
  });

  it('prêt avant la fin de N : N+1 démarre exactement à fin(N) + 250 ms', async () => {
    const h = build();
    h.queue.beginConversation();
    h.queue.enqueue(segment(1, 'Premiere.'));
    h.queue.enqueue(segment(2, 'Deuxieme.'));
    h.queue.completeConversation();
    await settle();
    h.synths[0].d.resolve({});
    await settle();
    h.synths[1].d.resolve({}); // synthèse de 2 demandée après celle de 1
    await settle();
    expect(h.starts.map((s) => s.text)).toEqual(['Premiere.']);

    await vi.advanceTimersByTimeAsync(100);
    h.endPlayback(); // fin de 1 à t = 100
    await vi.advanceTimersByTimeAsync(249);
    expect(h.starts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.starts).toHaveLength(2);
    expect(h.starts[1].at).toBe(350);
  });

  it('prêt après la pause : N+1 démarre dès qu’il est prêt, sans pause supplémentaire', async () => {
    const h = build();
    h.queue.beginConversation();
    h.queue.enqueue(segment(1, 'Premiere.'));
    h.queue.enqueue(segment(2, 'Deuxieme.'));
    h.queue.completeConversation();
    await settle();
    h.synths[0].d.resolve({});
    await settle();

    await vi.advanceTimersByTimeAsync(100);
    h.endPlayback(); // fin de 1 à t = 100 ; pause jusqu'à t = 350
    await vi.advanceTimersByTimeAsync(400); // t = 500 : la synthèse de 2 a trop duré
    h.synths[1].d.resolve({});
    await settle();
    expect(h.starts).toHaveLength(2);
    expect(h.starts[1].at).toBe(500); // max(fin + pause, prêt) = max(350, 500)
  });

  it('arrêt pendant la pause : rien ne démarre après, aucun timer orphelin', async () => {
    const h = build();
    h.queue.beginConversation();
    h.queue.enqueue(segment(1, 'Premiere.'));
    h.queue.enqueue(segment(2, 'Deuxieme.'));
    h.queue.completeConversation();
    await settle();
    h.synths[0].d.resolve({});
    await settle();

    await vi.advanceTimersByTimeAsync(100);
    h.endPlayback(); // pause en cours
    h.queue.clear(); // arrêt pendant la pause
    h.synths[1]?.d.resolve({});
    await vi.advanceTimersByTimeAsync(2000);
    await settle();
    expect(h.starts.map((s) => s.text)).toEqual(['Premiere.']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('échec de N : N+1 démarre quand il est prêt, la file ne reste pas bloquée', async () => {
    const h = build();
    h.failing.add('Premiere.');
    h.queue.beginConversation();
    h.queue.enqueue(segment(1, 'Premiere.'));
    h.queue.enqueue(segment(2, 'Deuxieme.'));
    h.queue.completeConversation();
    await settle();
    h.synths[0].d.resolve({});
    await settle(); // la lecture de 1 échoue sans rappel de fin
    await vi.advanceTimersByTimeAsync(100);
    h.synths[1].d.resolve({});
    await settle();
    expect(h.starts.map((s) => s.text)).toEqual(['Premiere.', 'Deuxieme.']);
    expect(h.starts[1].at).toBe(100);
  });
});
