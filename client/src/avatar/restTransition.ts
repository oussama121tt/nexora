// ANIM.1 — transitions entre clips de repos : fondu croisé de 1,2 s, jamais une coupure sèche.
// Fonctions pures (testées) ; le câblage est dans GestureLibrary.startMoodClip.

/** Clips de repos (pool d'attente calme). Les autres moods gardent leur fondu existant. */
export const REST_CLIPS: readonly string[] = ['idle-base', 'idle', 'happy-idle'];

/** Durée du fondu croisé entre deux clips de repos (secondes). */
export const REST_CROSSFADE_S = 1.2;

export function isRestClip(tag: string | null | undefined): boolean {
  return !!tag && REST_CLIPS.includes(tag);
}

/**
 * Durée du fondu pour passer de `prev` à `next` : REST_CROSSFADE_S entre deux clips de repos
 * différents, sinon la durée par défaut.
 */
export function restFadeDuration(prev: string | null | undefined, next: string, fallback: number): number {
  return isRestClip(prev) && isRestClip(next) && prev !== next ? REST_CROSSFADE_S : fallback;
}

/**
 * Poids du clip sortant et du clip entrant à l'instant t (secondes) d'un fondu de durée `duration`.
 * Pendant tout le fondu : poids intermédiaires, somme égale à 1.
 */
export function crossfadeWeights(t: number, duration: number): { out: number; in: number } {
  if (duration <= 0 || t <= 0) return { out: 1, in: 0 };
  if (t >= duration) return { out: 0, in: 1 };
  const inW = t / duration;
  return { out: 1 - inW, in: inW };
}
