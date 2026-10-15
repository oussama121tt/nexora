/**
 * NEXORA-FIX2 §2C.13 — mode de rendu et paliers de qualité (fonctions pures).
 *
 * `?render=direct|legacy` (défaut direct) :
 *  - legacy : comportement d'avant (high = composer MSAA + bokeh + bloom +
 *    vignette ; medium = composer + vignette ; low = rendu direct sans ombres).
 *  - direct : "ultra" = l'ancien high (jamais choisi automatiquement) ; high et
 *    medium = rendu direct (MSAA du contexte), vignette en overlay CSS, ombres
 *    2048 / 1024 ; low inchangé.
 *
 * `?quality=ultra|high|medium|low` verrouille le palier en mode direct (pas de
 * descente automatique) ; en legacy, il ne fait que fixer le palier initial.
 */

export type RenderMode = 'direct' | 'legacy';
export type QualityLevel = 'ultra' | 'high' | 'medium' | 'low';

export const QUALITY_LEVELS: readonly QualityLevel[] = ['ultra', 'high', 'medium', 'low'];

export interface TierSettings {
  /** Rendu par l'EffectComposer (sinon renderer.render direct). */
  composer: boolean;
  bokeh: boolean;
  bloom: boolean;
  /** Vignette du composer (passe shader). */
  vignettePass: boolean;
  /** Vignette en overlay CSS (rendu direct). */
  vignetteCss: boolean;
  /** Taille de la shadow map de la lumière principale ; null = sans ombres. */
  shadowMapSize: number | null;
  /** Lumières de remplissage et de contour. */
  fillRim: boolean;
}

const LEGACY_HIGH: TierSettings = { composer: true, bokeh: true, bloom: true, vignettePass: true, vignetteCss: false, shadowMapSize: 2048, fillRim: true };
const LEGACY_MEDIUM: TierSettings = { composer: true, bokeh: false, bloom: false, vignettePass: true, vignetteCss: false, shadowMapSize: 1024, fillRim: true };
const LOW: TierSettings = { composer: false, bokeh: false, bloom: false, vignettePass: false, vignetteCss: false, shadowMapSize: null, fillRim: false };
const DIRECT_HIGH: TierSettings = { composer: false, bokeh: false, bloom: false, vignettePass: false, vignetteCss: true, shadowMapSize: 2048, fillRim: true };
const DIRECT_MEDIUM: TierSettings = { ...DIRECT_HIGH, shadowMapSize: 1024 };

/** `?render=` ; toute autre valeur (ou absence) : direct. */
export function readRenderMode(search: string | null): RenderMode {
  if (search === null) return 'direct';
  return new URLSearchParams(search).get('render') === 'legacy' ? 'legacy' : 'direct';
}

/**
 * `?quality=` : palier initial et verrouillage. Valeur absente ou invalide :
 * `fallback`, non verrouillé. En legacy, ultra n'existe pas (= high) et rien
 * n'est verrouillé.
 */
export function readQualityParam(search: string | null, mode: RenderMode, fallback: QualityLevel): { level: QualityLevel; locked: boolean } {
  const raw = search === null ? null : new URLSearchParams(search).get('quality');
  const valid = raw !== null && (QUALITY_LEVELS as readonly string[]).includes(raw);
  let level: QualityLevel = valid ? (raw as QualityLevel) : fallback;
  if (mode === 'legacy' && level === 'ultra') level = 'high';
  return { level, locked: mode === 'direct' && valid };
}

/** Réglages d'un palier selon le mode. */
export function tierSettings(mode: RenderMode, level: QualityLevel): TierSettings {
  if (level === 'low') return LOW;
  if (mode === 'legacy') return level === 'medium' ? LEGACY_MEDIUM : LEGACY_HIGH;
  if (level === 'ultra') return LEGACY_HIGH;
  return level === 'medium' ? DIRECT_MEDIUM : DIRECT_HIGH;
}

/**
 * Palier suivant de la descente / remontée automatiques (seuils inchangés,
 * appliqués par QualityManager). Ultra descend vers high mais n'est jamais
 * atteint en remontée.
 */
export function autoStep(level: QualityLevel, direction: 'down' | 'up', floor: QualityLevel = 'low'): QualityLevel | null {
  if (direction === 'down') {
    // §2C.15 : plancher de la descente automatique (direct : medium).
    const order: QualityLevel[] = ['ultra', 'high', 'medium', 'low'];
    const next = level === 'ultra' ? 'high' : level === 'high' ? 'medium' : level === 'medium' ? 'low' : null;
    if (next === null || order.indexOf(next) > order.indexOf(floor)) return null;
    return next;
  }
  if (level === 'low') return 'medium';
  if (level === 'medium') return 'high';
  return null;
}
