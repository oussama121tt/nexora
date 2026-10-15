/**
 * NEXORA-FIX2 §2C.12 (étape 3) — éclairage et expression de base du visage,
 * derrière l'interrupteur `?look=0|1` (défaut LOOK_ENABLED_DEFAULT ; à 0, le
 * rendu d'avant est reproduit à l'identique). Fonctions pures (sans three.js).
 */

/** `?look=0|1` ; toute autre valeur (ou absence) : défaut. */
export function readLookParam(search: string | null, fallback: boolean): boolean {
  if (search === null) return fallback;
  const raw = new URLSearchParams(search).get('look');
  if (raw === '0') return false;
  if (raw === '1') return true;
  return fallback;
}

/**
 * Atténuation three.js d'une lumière ponctuelle ou spot à decay 0 et portée
 * `cutoff` : (1 - (d / cutoff)^4)^2, bornée à [0, 1] (getDistanceAttenuation).
 */
export function cutoffFalloff(d: number, cutoff: number): number {
  if (cutoff <= 0) return 1;
  const r = Math.min(1, Math.max(0, d / cutoff));
  const s = 1 - r ** 4;
  return s * s;
}

/**
 * Lumière d'appoint du visage : portée = distance au visage × factor (elle
 * s'éteint avant le décor du fond) et intensité compensée pour donner
 * `intensityAtFace` au visage.
 */
export function faceLightRange(faceDist: number, factor: number, intensityAtFace: number): { distance: number; intensity: number } {
  const distance = faceDist * factor;
  const f = cutoffFalloff(faceDist, distance);
  return { distance, intensity: f > 0 ? intensityAtFace / f : 0 };
}

export type LookAvatarState = 'idle' | 'listening' | 'thinking' | 'speaking';

/**
 * Poids cible de l'expression `happy` de base : `base` en idle et à l'écoute,
 * 0 en parole (bouche laissée aux visèmes), en réflexion, ou quand une autre
 * émotion que neutral est active.
 */
export function baseHappyTarget(state: LookAvatarState, speaking: boolean, currentEmotion: string, base: number): number {
  if (speaking || state === 'speaking' || state === 'thinking') return 0;
  if (currentEmotion !== 'neutral' && currentEmotion !== 'happy') return 0;
  return base;
}

/** Rapproche `current` de `target` (fondu exponentiel, `rate` en 1/s). */
export function approach(current: number, target: number, delta: number, rate: number): number {
  return current + (target - current) * (1 - Math.exp(-delta * rate));
}

export interface FaceCompSettings {
  intensity: number;
  aimOffsetY: number;
  color: number;
  eyeBoost: number;
}

/**
 * §2C.14 — réglages de l'appoint du visage selon la compensation « rendu
 * direct » (sans composer ni bloom) et la teinte chaude (`?warm=`).
 */
export function faceCompSettings(
  directFace: boolean,
  warm: boolean,
  c: { intensity: number; directIntensity: number; directWarmIntensity: number; directAimOffsetY: number; color: number; warmColor: number; directEyeBoost: number },
): FaceCompSettings {
  if (!directFace) return { intensity: c.intensity, aimOffsetY: 0, color: c.color, eyeBoost: 0 };
  return {
    intensity: warm ? c.directWarmIntensity : c.directIntensity,
    aimOffsetY: c.directAimOffsetY,
    color: warm ? c.warmColor : c.color,
    eyeBoost: c.directEyeBoost,
  };
}

