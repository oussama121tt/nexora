/**
 * NEXORA-FIX2 §2C.16 (étape 2a) — journal chronologique du démarrage, sous
 * `?debug=1` seulement (aucun coût sinon) : étapes horodatées depuis la
 * navigation (performance.now(), t0 = début de navigation), visibilité de la
 * page et ses changements, nombre de rAF pendant le chargement, plus longue
 * tâche (PerformanceObserver longtask), ressources lourdes (VRM, salle, clips).
 * Lu par le bouton « Copier JSON perf » (champ `startup`) et affiché en une
 * ligne en console au retrait de l'écran de chargement.
 */

export interface StartupMark { t: number; name: string; info?: string }

export interface StartupLog {
  marks: StartupMark[];
  visibility: Array<{ t: number; state: string }>;
  visibilityAtStart: string;
  rafDuringLoading: number;
  maxRafGapMs: number;
  longestTask: { t: number; ms: number; origin: string } | null;
  resources: Array<{ name: string; startMs: number; durationMs: number; bytes: number }>;
}

let log: StartupLog | null = null;
let rafCounting = false;

const now = (): number => Math.round(performance.now());

/** Démarre le journal (no-op hors debug). */
export function startStartupLog(enabled: boolean): void {
  if (!enabled || log || typeof window === 'undefined') return;
  log = { marks: [], visibility: [], visibilityAtStart: document.visibilityState, rafDuringLoading: 0, maxRafGapMs: 0, longestTask: null, resources: [] };
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
  if (nav) {
    log.marks.push({ t: Math.round(nav.responseEnd), name: 'html reçu' });
    if (nav.domContentLoadedEventEnd > 0) log.marks.push({ t: Math.round(nav.domContentLoadedEventEnd), name: 'scripts chargés (DOMContentLoaded)' });
  }
  mark('main() démarré');
  document.addEventListener('visibilitychange', () => log?.visibility.push({ t: now(), state: document.visibilityState }));
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!log) return;
        if (!log.longestTask || e.duration > log.longestTask.ms) {
          const attr = (e as PerformanceEntry & { attribution?: Array<{ containerType?: string; containerName?: string; containerSrc?: string }> }).attribution?.[0];
          log.longestTask = { t: Math.round(e.startTime), ms: Math.round(e.duration), origin: `${e.name}${attr?.containerType ? ` (${attr.containerType} ${attr.containerSrc || attr.containerName || ''})` : ''} — après « ${lastMarkBefore(e.startTime)} »` };
        }
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    // longtask non supporté
  }
  // rAF pendant le chargement : compte et plus long intervalle (suspendus si la page est masquée)
  rafCounting = true;
  let last = performance.now();
  const tick = (): void => {
    if (!log || !rafCounting) return;
    const n = performance.now();
    log.rafDuringLoading++;
    log.maxRafGapMs = Math.max(log.maxRafGapMs, Math.round(n - last));
    last = n;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function lastMarkBefore(t: number): string {
  if (!log) return '';
  let name = 'navigation';
  for (const m of log.marks) if (m.t <= t) name = m.name;
  return name;
}

/** Étape horodatée (no-op hors debug). */
export function mark(name: string, info?: string): void {
  log?.marks.push({ t: now(), name, info });
}

/** Fin du chargement : arrête le compteur de rAF, relève les ressources lourdes. */
export function finishStartupLog(): void {
  if (!log) return;
  rafCounting = false;
  const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  const pick = (re: RegExp) => res.filter((r) => re.test(r.name));
  const one = (label: string, list: PerformanceResourceTiming[]) => {
    if (!list.length) return;
    const start = Math.min(...list.map((r) => r.startTime));
    const end = Math.max(...list.map((r) => r.responseEnd));
    const bytes = list.reduce((s, r) => s + (r.encodedBodySize || r.transferSize || 0), 0);
    log!.resources.push({ name: `${label}${list.length > 1 ? ` ×${list.length}` : ''}`, startMs: Math.round(start), durationMs: Math.round(end - start), bytes });
  };
  one('VRM', pick(/\.vrm(\?|$)/));
  one('salle GLB', pick(/\.glb(\?|$)/));
  one('clips .vrma', pick(/\.vrma(\?|$)/));
}

/** Copie du journal (JSON perf). */
export function getStartupLog(): StartupLog | null {
  return log ? JSON.parse(JSON.stringify(log)) as StartupLog : null;
}

/** Une ligne lisible pour la console. */
export function formatStartupLog(l: StartupLog | null = log): string {
  if (!l) return '';
  const marks = l.marks.slice().sort((a, b) => a.t - b.t).map((m) => `${(m.t / 1000).toFixed(2)}s ${m.name}${m.info ? ` [${m.info}]` : ''}`).join(' | ');
  const vis = l.visibility.map((v) => `${(v.t / 1000).toFixed(2)}s ${v.state}`).join(', ') || 'aucun';
  const res = l.resources.map((r) => `${r.name} ${(r.bytes / 1e6).toFixed(1)} Mo en ${r.durationMs} ms (début ${(r.startMs / 1000).toFixed(2)}s)`).join(' ; ');
  const lt = l.longestTask ? `${l.longestTask.ms} ms à ${(l.longestTask.t / 1000).toFixed(2)}s ${l.longestTask.origin}` : 'aucune';
  return `[startup] ${marks} || visibilité au départ ${l.visibilityAtStart}, changements : ${vis} || rAF pendant le chargement ${l.rafDuringLoading}, plus grand intervalle ${l.maxRafGapMs} ms || plus longue tâche ${lt} || ${res}`;
}
