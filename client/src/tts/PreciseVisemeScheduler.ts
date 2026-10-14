import { AudioClock } from '../audio/AudioClock.js';
import { TimelineCursor } from '../audio/TimelineCursor.js';
import type { TTSResultTiming } from '../app/types.js';

export type MouthViseme = 'aa' | 'ee' | 'ih' | 'oh' | 'ou' | 'close' | 'sil';

export interface VisemeCallback {
  (viseme: MouthViseme, intensity: number): void;
}

export interface VisemeTimelineEntry {
  t: number;
  viseme: MouthViseme;
  weight: number;
  char?: string;
}

const DIGRAPH_MAP: Record<string, { viseme: MouthViseme; weight: number }> = {
  'ou': { viseme: 'ou', weight: 0.85 },
  'oi': { viseme: 'oh', weight: 0.85 },
  'on': { viseme: 'oh', weight: 0.85 },
  'om': { viseme: 'oh', weight: 0.85 },
  'an': { viseme: 'aa', weight: 0.85 },
  'am': { viseme: 'aa', weight: 0.85 },
  'en': { viseme: 'ee', weight: 0.80 },
  'em': { viseme: 'ee', weight: 0.80 },
  'in': { viseme: 'ih', weight: 0.80 },
  'im': { viseme: 'ih', weight: 0.80 },
  'un': { viseme: 'ou', weight: 0.80 },
  'um': { viseme: 'ou', weight: 0.80 },
  'eu': { viseme: 'ee', weight: 0.80 },
  'eau': { viseme: 'oh', weight: 0.85 },
  'ea': { viseme: 'oh', weight: 0.85 },
  'au': { viseme: 'oh', weight: 0.85 },
  'ai': { viseme: 'ee', weight: 0.80 },
  'ei': { viseme: 'ee', weight: 0.80 },
  'ch': { viseme: 'ih', weight: 0.45 },
};

const VOWEL_MAP: Record<string, { viseme: MouthViseme; weight: number }> = {
  'a': { viseme: 'aa', weight: 0.85 },
  'à': { viseme: 'aa', weight: 0.85 },
  'â': { viseme: 'aa', weight: 0.85 },
  'ä': { viseme: 'aa', weight: 0.85 },
  'e': { viseme: 'ee', weight: 0.80 },
  'é': { viseme: 'ee', weight: 0.80 },
  'è': { viseme: 'ee', weight: 0.80 },
  'ê': { viseme: 'ee', weight: 0.80 },
  'ë': { viseme: 'ee', weight: 0.80 },
  'i': { viseme: 'ih', weight: 0.80 },
  'î': { viseme: 'ih', weight: 0.80 },
  'ï': { viseme: 'ih', weight: 0.80 },
  'y': { viseme: 'ih', weight: 0.80 },
  'o': { viseme: 'oh', weight: 0.85 },
  'ô': { viseme: 'oh', weight: 0.85 },
  'ö': { viseme: 'oh', weight: 0.85 },
  'u': { viseme: 'ou', weight: 0.80 },
  'ù': { viseme: 'ou', weight: 0.80 },
  'û': { viseme: 'ou', weight: 0.80 },
  'ü': { viseme: 'ou', weight: 0.80 },
};

const BILABIAL_CONSONANTS = new Set(['b', 'p', 'm']);
const TEETH_CONSONANTS = new Set(['f', 'v']);
const TONGUE_CONSONANTS = new Set(['t', 'd', 'n', 'l', 's', 'z', 'r', 'c', 'g', 'k', 'j', 'x', 'q', 'w']);

export function charToVisemeInfo(char: string, nextChar?: string): { viseme: MouthViseme; weight: number } {
  const lower = char.toLowerCase();
  const nextLower = nextChar?.toLowerCase() ?? '';

  if (lower === ' ' || lower === '\n' || lower === '\t' || ['.', ',', ';', ':', '!', '?', '-', '—', "'"].includes(lower)) {
    return { viseme: 'sil', weight: 0.0 };
  }

  if (nextLower && DIGRAPH_MAP[lower + nextLower]) {
    return DIGRAPH_MAP[lower + nextLower];
  }

  if (VOWEL_MAP[lower]) {
    return VOWEL_MAP[lower];
  }

  if (BILABIAL_CONSONANTS.has(lower)) {
    return { viseme: 'close', weight: 0.85 };
  }

  if (TEETH_CONSONANTS.has(lower)) {
    return { viseme: 'ee', weight: 0.45 };
  }

  if (TONGUE_CONSONANTS.has(lower)) {
    return { viseme: 'ih', weight: 0.40 };
  }

  return { viseme: 'ih', weight: 0.35 };
}

export interface VisemeSyncLog {
  viseme: MouthViseme;
  weight: number;
  char?: string;
  scheduledT: number;
  actualT: number;
  deltaMs: number;
  inSync80ms: boolean;
}

export class PreciseVisemeScheduler {
  private audioClock: AudioClock;
  private cursor: TimelineCursor;
  private callback: VisemeCallback | null = null;
  private timeline: VisemeTimelineEntry[] = [];
  private syncLogs: VisemeSyncLog[] = [];
  private rafId: number | null = null;
  private timeoutId: ReturnType<typeof setTimeout> | null = null;
  private segmentEndTime = 0;
  private isActive = false;
  private debugMode = false;

  constructor(audioClock: AudioClock) {
    this.audioClock = audioClock;
    this.cursor = new TimelineCursor();
    this.debugMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('debug') === '1';
  }

  setCallback(callback: VisemeCallback): void {
    this.callback = callback;
  }

  getTimeline(): VisemeTimelineEntry[] {
    return this.timeline;
  }

  getSyncLogs(): VisemeSyncLog[] {
    return this.syncLogs;
  }

  buildTimeline(timing: TTSResultTiming, segmentStartTime: number): VisemeTimelineEntry[] {
    if (timing.type !== 'chars' || timing.characters.length === 0) {
      return [];
    }

    const { characters, startTimes, endTimes } = timing;
    const entries: VisemeTimelineEntry[] = [];
    const totalChars = characters.length;

    for (let i = 0; i < totalChars; i++) {
      const char = characters[i];
      const nextChar = i + 1 < totalChars ? characters[i + 1] : undefined;
      const info = charToVisemeInfo(char, nextChar);

      const startSec = segmentStartTime + startTimes[i] / 1000;
      const endSec = segmentStartTime + endTimes[i] / 1000;
      const duration = Math.max(0, endSec - startSec);

      if (duration <= 0.005) continue;

      if (info.viseme === 'sil') {
        entries.push({ t: startSec, viseme: 'sil', weight: 0.0, char: ' ' });
        continue;
      }

      // Bilabial consonants (b, p, m): firm mouth closure
      if (info.viseme === 'close') {
        // Coarticulation: begin closing slightly early (20 ms lead)
        const closeStart = Math.max(segmentStartTime, startSec - 0.020);
        entries.push({ t: closeStart, viseme: 'close', weight: info.weight, char });
        // Hold through duration, then taper at end
        entries.push({ t: endSec, viseme: 'close', weight: info.weight * 0.5, char });
        continue;
      }

      // Vowels & other consonants: anticipatory coarticulation with adjacent phonemes
      const prevInfo = i > 0 ? charToVisemeInfo(characters[i - 1]) : null;
      if (prevInfo && prevInfo.viseme !== 'sil' && prevInfo.viseme !== 'close') {
        // Blend in 25 ms before nominal acoustic onset
        const blendTime = Math.max(segmentStartTime, startSec - 0.025);
        entries.push({ t: blendTime, viseme: info.viseme, weight: info.weight * 0.4, char });
      }

      // Peak target
      entries.push({ t: startSec + 0.010, viseme: info.viseme, weight: info.weight, char });

      // Sustain through character duration with slight decay
      if (duration > 0.040) {
        entries.push({ t: endSec - 0.015, viseme: info.viseme, weight: info.weight * 0.8, char });
      }
    }

    // Append final resting closure at the end
    const lastEnd = segmentStartTime + (endTimes[endTimes.length - 1] ?? 0) / 1000;
    entries.push({ t: lastEnd + 0.05, viseme: 'sil', weight: 0.0, char: ' ' });

    // Sort by timestamp
    entries.sort((a, b) => a.t - b.t);

    return entries;
  }

  start(timing: TTSResultTiming, segmentStartTime: number): void {
    this.stop();

    if (timing.type !== 'chars' || timing.characters.length === 0) {
      if (this.debugMode) console.info('[PreciseViseme] No character timestamps, falling back to RMS');
      return;
    }

    this.timeline = this.buildTimeline(timing, segmentStartTime);
    this.cursor.setTimeline(this.timeline, []);
    this.syncLogs = [];
    this.isActive = true;

    const lastEndTimeMs = timing.endTimes[timing.endTimes.length - 1] ?? 0;
    this.segmentEndTime = segmentStartTime + lastEndTimeMs / 1000;

    if (this.debugMode) {
      console.info(`[PreciseViseme] Scheduled ${this.timeline.length} timeline keyframes on AudioClock`);
      if (typeof window !== 'undefined') {
        (window as any).__visemeTimeline = this.timeline;
      }
    }

    this.tick();
  }

  private tick = (): void => {
    if (!this.isActive) return;

    const now = this.audioClock.now();
    const { visemes } = this.cursor.advance(now);

    if (visemes.length > 0) {
      for (const v of visemes) {
        const deltaMs = Math.abs(now - v.t) * 1000;
        this.syncLogs.push({
          viseme: v.viseme,
          weight: v.weight,
          char: v.char,
          scheduledT: Number(v.t.toFixed(3)),
          actualT: Number(now.toFixed(3)),
          deltaMs: Number(deltaMs.toFixed(2)),
          inSync80ms: deltaMs <= 80
        });
      }
      const latest = visemes[visemes.length - 1];
      this.callback?.(latest.viseme, latest.weight);
    }

    if (now >= this.segmentEndTime + 0.10 && !this.cursor.hasPending()) {
      this.stop();
      return;
    }

    if (typeof requestAnimationFrame !== 'undefined') {
      this.rafId = requestAnimationFrame(this.tick);
    } else {
      this.timeoutId = setTimeout(this.tick, 16);
    }
  };

  stop(): void {
    this.isActive = false;
    if (this.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.timeoutId !== null) {
      clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    this.cursor.reset();
    this.callback?.('sil', 0.0);
  }

  setDebugMode(enabled: boolean): void {
    this.debugMode = enabled;
  }
}