import type { Page } from '@playwright/test';

// Mesure du repos : fenêtres de 10 s de temps réel, retenues seulement si aucun geste ponctuel n'est actif.
// Voir docs/E2E.md.

export const CALM_MOOD_CLIPS = ['idle', 'idle-base'];
export const ARM_JOINTS = ['leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm', 'leftHand', 'rightHand'];
export const WINDOW_MS = 10000;
export const SAMPLE_MS = 50;
export const MAX_ATTEMPTS = 6;
export const WINDOWS_NEEDED = 3;

export interface RestSample {
  head: { x: number; y: number; z: number } | null;
  chest: { x: number; y: number; z: number } | null;
  headY: number;
  arms: Record<string, { x: number; y: number; z: number } | null>;
  blink: number;
  oneshot: string | null;
  moodClip: string | null;
  moodWeight: number;
}

export interface RestMetrics {
  headPitch: number;
  headYaw: number;
  headRoll: number;
  chestPitch: number;
  armMax: number;
  headMotion: number;
  blinks: number;
  fadeArmMax: number;
  fadeWindows: number;
}

export interface RestWindowResult {
  valid: boolean;
  reason: string | null;
  metrics: RestMetrics | null;
  clipsSeen?: string[];
}

const range = (values: number[]) => (values.length ? Math.max(...values) - Math.min(...values) : 0);

/** Lit une fenêtre de WINDOW_MS en repos supposé, puis décide si elle est pure. */
export async function sampleRestWindow(page: Page): Promise<RestWindowResult> {
  const samples = await page.evaluate(async ({ windowMs, sampleMs, armJoints }) => {
    const dbg = window.__avatarDebug!;
    const out: Array<{ head: { x: number; y: number; z: number } | null; chest: { x: number; y: number; z: number } | null; headY: number; arms: Record<string, { x: number; y: number; z: number } | null>; blink: number; oneshot: string | null; moodClip: string | null; moodWeight: number }> = [];
    const start = performance.now();
    while (performance.now() - start < windowMs) {
      await new Promise((resolve) => setTimeout(resolve, sampleMs));
      const g = dbg.getGestureDebugState();
      const pos = dbg.getBonePosition('head');
      out.push({
        head: dbg.getBoneRotation('head'),
        chest: dbg.getBoneRotation('chest'),
        headY: pos ? pos.y : 0,
        arms: Object.fromEntries(armJoints.map((n: string) => [n, dbg.getBoneRotation(n)])),
        blink: dbg.getExpressionWeights().blink ?? 0,
        oneshot: g?.oneshot ?? null,
        moodClip: g?.moodClip ?? null,
        moodWeight: g?.moodWeight ?? 0,
      });
    }
    return out;
  }, { windowMs: WINDOW_MS, sampleMs: SAMPLE_MS, armJoints: ARM_JOINTS });

  const reasons: string[] = [];
  if (samples.some((s) => s.oneshot !== null)) reasons.push('geste ponctuel actif');
  // Un fondu entre clips de repos (idle ↔ idle-base) reste du repos : seul un geste ponctuel exclut la fenêtre.
  const clipsSeen = [...new Set(samples.map((s) => s.moodClip ?? 'null'))].sort();
  // Régime stable : fondu terminé (poids ≥ 0,99). Les amplitudes sont mesurées là ; les fondus à part.
  // ANIM.1 : une transition est aussi un changement d'identité du clip actif, pendant la durée du fondu (1,2 s).
  const fadeSamples = Math.ceil(1200 / SAMPLE_MS);
  const inTransition = samples.map((s, i) => {
    if (s.moodWeight < 0.99) return true;
    for (let k = Math.max(1, i - fadeSamples); k <= i; k++) {
      if (samples[k].moodClip !== samples[k - 1].moodClip) return true;
    }
    return false;
  });
  const steady = samples.filter((_, i) => !inTransition[i]);
  const fading = samples.filter((_, i) => inTransition[i]);
  if (fading.length > 0.4 * samples.length) reasons.push('fondus trop fréquents (>40 % de la fenêtre)');
  if (reasons.length) return { valid: false, reason: reasons.join(', '), metrics: null, clipsSeen };

  const armRangeOf = (set: typeof samples) => Math.max(...ARM_JOINTS.map((n) => Math.max(
    range(set.map((s) => s.arms[n]?.x ?? 0)),
    range(set.map((s) => s.arms[n]?.y ?? 0)),
    range(set.map((s) => s.arms[n]?.z ?? 0)),
  )));
  // Amplitude au repos = oscillation DANS un même clip stable (≥ 1 s) ; le maximum des clips est retenu.
  // L'écart de pose entre deux clips est une transition (fondu), mesurée à part (fadeArmMax).
  const groups = [...new Set(steady.map((s) => s.moodClip ?? 'null'))]
    .map((c) => steady.filter((s) => (s.moodClip ?? 'null') === c))
    .filter((g) => g.length >= 20);
  if (groups.length === 0) return { valid: false, reason: 'pas assez de temps stable dans un même clip', metrics: null, clipsSeen };
  const onGroups = (f: (g: typeof samples) => number) => Math.max(...groups.map(f));
  const axis = (f: (s: (typeof samples)[number]) => { x: number; y: number; z: number } | null, a: 'x' | 'y' | 'z') =>
    onGroups((g) => range(g.map((s) => f(s)?.[a] ?? 0)));
  const armMax = onGroups((g) => armRangeOf(g));
  const fadeArmMax = fading.length ? armRangeOf(fading) : 0;
  let blinks = 0;
  samples.forEach((s, i) => { if (s.blink > 0.5 && (i === 0 || samples[i - 1].blink <= 0.5)) blinks++; });
  return {
    valid: true,
    reason: null,
    clipsSeen,
    metrics: {
      headPitch: axis((s) => s.head, 'x'),
      headYaw: axis((s) => s.head, 'y'),
      headRoll: axis((s) => s.head, 'z'),
      chestPitch: axis((s) => s.chest, 'x'),
      armMax,
      headMotion: onGroups((g) => range(g.map((s) => s.headY))),
      blinks,
      fadeArmMax,
      fadeWindows: fading.length,
    },
  };
}

/** Recueille WINDOWS_NEEDED fenêtres pures (6 essais au plus) et renvoie les médianes. */
export async function measureRest(page: Page): Promise<{ windows: RestWindowResult[]; median: RestMetrics | null; attempts: number }> {
  const windows: RestWindowResult[] = [];
  let attempts = 0;
  while (attempts < MAX_ATTEMPTS && windows.filter((w) => w.valid).length < WINDOWS_NEEDED) {
    attempts++;
    windows.push(await sampleRestWindow(page));
  }
  const valid = windows.filter((w) => w.valid).map((w) => w.metrics!);
  if (valid.length < WINDOWS_NEEDED) return { windows, median: null, attempts };
  const med = (f: (m: RestMetrics) => number) => {
    const v = valid.map(f).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  return {
    windows,
    attempts,
    median: {
      headPitch: med((m) => m.headPitch),
      headYaw: med((m) => m.headYaw),
      headRoll: med((m) => m.headRoll),
      chestPitch: med((m) => m.chestPitch),
      armMax: med((m) => m.armMax),
      headMotion: med((m) => m.headMotion),
      blinks: med((m) => m.blinks),
      fadeArmMax: med((m) => m.fadeArmMax),
      fadeWindows: med((m) => m.fadeWindows),
    },
  };
}
