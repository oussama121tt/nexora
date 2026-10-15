/**
 * NEXORA-FIX2 §2C.13 (étape 4c) — sous `?debug=1` seulement : signale en
 * console tout handler d'événement, setTimeout ou callback rAF de plus de
 * `thresholdMs` (nom, durée, pile courte d'enregistrement). Rien n'est
 * installé hors debug (coût nul).
 */

type AnyFn = (...args: unknown[]) => unknown;

/** 3 premières lignes utiles d'une pile (sans la ligne « Error » ni ce module). */
export function shortStack(stack: string | undefined, lines = 3): string {
  if (!stack) return '';
  return stack
    .split('\n')
    .slice(1)
    .map((l) => l.trim())
    .filter((l) => l && !l.includes('longTasks'))
    .slice(0, lines)
    .join(' | ');
}

/** Enveloppe `fn` : mesure sa durée et appelle `report` au-delà du seuil. */
export function timed<T extends AnyFn>(fn: T, label: string, stack: string, thresholdMs: number, report: (msg: string) => void, now: () => number = () => performance.now()): T {
  return function (this: unknown, ...args: unknown[]) {
    const t0 = now();
    try {
      return fn.apply(this, args);
    } finally {
      const dt = now() - t0;
      if (dt > thresholdMs) report(`[longtask] ${label} ${fn.name || '(anonyme)'} ${dt.toFixed(1)} ms — ${stack}`);
    }
  } as T;
}

export function installLongTaskLogger(thresholdMs = 50): void {
  if (typeof window === 'undefined' || (window as { __longTasksInstalled?: boolean }).__longTasksInstalled) return;
  (window as { __longTasksInstalled?: boolean }).__longTasksInstalled = true;
  const report = (msg: string) => console.warn(msg);

  // Tâches longues hors des enveloppes (promesses, parsing, GC) : sans pile.
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (e.duration > thresholdMs) report(`[longtask] tâche ${e.name} ${e.duration.toFixed(1)} ms à ${e.startTime.toFixed(0)} ms (PerformanceObserver, sans pile)`);
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // longtask non supporté
  }

  const origTimeout = window.setTimeout.bind(window);
  window.setTimeout = ((handler: TimerHandler, ms?: number, ...rest: unknown[]) => {
    if (typeof handler !== 'function') return origTimeout(handler, ms, ...rest);
    return origTimeout(timed(handler as AnyFn, `setTimeout(${ms ?? 0})`, shortStack(new Error().stack), thresholdMs, report), ms, ...rest);
  }) as typeof window.setTimeout;

  const origRaf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
    origRaf(timed(cb as AnyFn, 'rAF', shortStack(new Error().stack), thresholdMs, report) as FrameRequestCallback)) as typeof window.requestAnimationFrame;

  // Handlers : enveloppe mémorisée par (listener, type) pour removeEventListener.
  const wrapped = new WeakMap<object, Map<string, EventListener>>();
  const proto = EventTarget.prototype;
  const origAdd = proto.addEventListener;
  const origRemove = proto.removeEventListener;
  proto.addEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    if (typeof listener !== 'function') return origAdd.call(this, type, listener, options);
    let byType = wrapped.get(listener);
    if (!byType) { byType = new Map(); wrapped.set(listener, byType); }
    let w = byType.get(type);
    if (!w) {
      const target = (this as { constructor?: { name?: string } })?.constructor?.name ?? 'EventTarget';
      w = timed(listener as AnyFn, `${target}.${type}`, shortStack(new Error().stack), thresholdMs, report) as EventListener;
      byType.set(type, w);
    }
    return origAdd.call(this, type, w, options);
  };
  proto.removeEventListener = function (this: EventTarget, type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    const w = typeof listener === 'function' ? wrapped.get(listener)?.get(type) : undefined;
    return origRemove.call(this, type, w ?? listener, options);
  };
}
