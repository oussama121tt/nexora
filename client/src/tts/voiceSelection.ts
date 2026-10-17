/**
 * NEXORA-FIX2 §2C.22 — choix automatique de la voix navigateur (sans dépendance).
 *
 * Ordre (le premier critère gagne, puis la région, puis l'ordre de la liste) :
 *  1. voix française neuronale (nom « Natural », « Online » ou « Neural ») et féminine (prénom de la liste) ;
 *  2. voix française neuronale ;
 *  3. voix française féminine ;
 *  4. autre voix française (« Google français » inclus).
 * Régions : fr-FR, puis fr-CA, fr-BE, fr-CH, puis les autres fr-*.
 * Hors ligne (`navigator.onLine === false`) ou après un échec réseau : seules les voix
 * locales (`localService === true`) sont retenues. Sans voix française, la fonction
 * renvoie null et l'appelant garde le comportement d'avant (première voix disponible).
 *
 * Le genre est déduit du prénom (liste connue) : une voix absente de la liste est
 * classée « non féminine » et ne gagne jamais le critère 1 ou 3.
 */

export interface VoiceLike {
  name: string;
  lang: string;
  localService: boolean;
}

/** Prénoms féminins de voix Microsoft/Edge françaises connues (liste non exhaustive). */
const FEMALE_VOICE_NAME = /\b(denise|eloise|éloïse|vivienne|hortense|sylvie|charline|ariane|julie|francoise|françoise|lea|léa|celeste|céleste|amelie|amélie|claire|anne|marie)\b/i;
const NEURAL_VOICE_NAME = /natural|online|neural/i;
const REGION_ORDER = ['fr-fr', 'fr-ca', 'fr-be', 'fr-ch'] as const;

/** Codes d'erreur speechSynthesis qui justifient un repli vers une voix locale. */
export const NETWORK_VOICE_ERRORS: ReadonlySet<string> = new Set([
  'network',
  'synthesis-unavailable',
  'synthesis-failed',
  'voice-unavailable',
  'timeout',
]);

export function isFrench(voice: VoiceLike): boolean {
  return voice.lang.toLowerCase().startsWith('fr');
}

export function isNeuralVoice(voice: VoiceLike): boolean {
  return NEURAL_VOICE_NAME.test(voice.name);
}

export function isFemaleVoice(voice: VoiceLike): boolean {
  return FEMALE_VOICE_NAME.test(voice.name);
}

/**
 * Préférence explicite entre voix de même qualité et même région (sinon l'ordre de la liste
 * du système décide) : Hortense avant Julie, etc. Les noms inconnus viennent après.
 */
const PREFERRED_NAMES = ['denise', 'vivienne', 'hortense', 'julie', 'eloise', 'sylvie', 'charline', 'ariane', 'francoise', 'lea', 'celeste', 'amelie', 'claire', 'anne', 'marie'];
function nameRank(name: string): number {
  const lower = name.toLowerCase();
  const idx = PREFERRED_NAMES.findIndex((n) => lower.includes(n));
  return idx >= 0 ? idx : PREFERRED_NAMES.length;
}

function regionRank(lang: string): number {
  const idx = REGION_ORDER.indexOf(lang.toLowerCase() as (typeof REGION_ORDER)[number]);
  return idx >= 0 ? idx : REGION_ORDER.length;
}

/** Rang de qualité (plus petit = meilleur) : neuronale+féminine, neuronale, féminine, autre. */
function tierRank(voice: VoiceLike): number {
  const neural = isNeuralVoice(voice);
  const female = isFemaleVoice(voice);
  if (neural && female) return 0;
  if (neural) return 1;
  if (female) return 2;
  return 3;
}

/** Hors ligne : Edge expose les voix en ligne avec `localService === false`. */
export function isOfflineNow(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Meilleure voix française pour la lecture automatique, ou null.
 * `offline` : ne retient que les voix locales (pas de réseau).
 */
export function pickFrenchVoice<T extends VoiceLike>(voices: readonly T[], offline = isOfflineNow()): T | null {
  const candidates = voices.filter((v) => isFrench(v) && (!offline || v.localService));
  if (candidates.length === 0) return null;
  let best = candidates[0];
  let bestKey = [tierRank(best), regionRank(best.lang), nameRank(best.name)] as const;
  for (const v of candidates.slice(1)) {
    const key = [tierRank(v), regionRank(v.lang), nameRank(v.name)] as const;
    if (key[0] < bestKey[0]
      || (key[0] === bestKey[0] && key[1] < bestKey[1])
      || (key[0] === bestKey[0] && key[1] === bestKey[1] && key[2] < bestKey[2])) {
      best = v;
      bestKey = key;
    }
  }
  return best;
}

/** Voix de repli locale après un échec d'une voix en ligne (fr d'abord, sinon toute voix locale). */
export function pickLocalFallback<T extends VoiceLike>(voices: readonly T[]): T | null {
  return pickFrenchVoice(voices, true) ?? voices.find((v) => v.localService) ?? null;
}

/** §2C.24 — voix Edge Natural/Online française féminine (niveau 3 de la chaîne), ou null. */
export function pickNaturalFrenchFemale<T extends VoiceLike>(voices: readonly T[], offline = isOfflineNow()): T | null {
  return pickFrenchVoice(voices.filter((v) => isNeuralVoice(v) && isFemaleVoice(v)), offline);
}
