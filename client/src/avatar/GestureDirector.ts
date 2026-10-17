/**
 * Tâche C5, LOT 1B — régie automatique des gestes (planificateur PUR).
 * Aucune dépendance three.js/DOM : (texte des phrases + état) → tags de
 * gestes. RNG injectable pour des tests déterministes (défaut Math.random).
 * L'exécution (fondu, un seul geste à la fois, orientation tableau) reste
 * dans GestureLibrary/main.ts ; ce module ne DÉCIDE que du quoi et quand.
 */
import catalog from './gestures.vrm1.json';
import {
  isPromoted,
  QUESTION_KEYWORD_RATIO,
  TIER_A_TAGS,
  WAVE_MIN_DURATION_S,
} from './gesturePolicy.js';

export type DirectorRng = () => number;

interface CatalogEntry {
  balise: string;
  fichier: string;
  categorie: string;
  boucle: boolean;
  auto: boolean;
  duree_s: number;
}

const ENTRIES = catalog as CatalogEntry[];
const BY_TAG = new Map(ENTRIES.map((e) => [e.balise, e]));

/**
 * Gestes de parole (« beats ») — NEXORA-FIX2 §2B.4 : dismissing (geste de
 * rejet, inapproprié en explication neutre) retiré ; talk3/explain/gesturing
 * réintégrés dès qu'ils passent l'audit (PROMOTED_TIER_B, phase 4).
 */
export const BEAT_POOL = [
  'gesturing2', 'presenting', 'encouraging',
];

/**
 * Variantes de fond — §2B.4 : idle2 (tête -34°) et idle3 (patinage) exclus.
 * Réintégration seulement sur PASS d'audit.
 */
export const BASE_POOL = ['idle-base', 'idle', 'happy-idle'];

/**
 * Après > 45 s d'inactivité — §2B.4 : stretch-neck (roll 28°) remplacé par
 * nod (look-around déjà BLOQUÉ §2.3).
 */
export const IDLE_LONG_POOL = ['encouraging', 'nod'];

/** Orientation vers le tableau pour point-board/present-board (deg, signe à confirmer visuellement). */
export const BOARD_YAW_DEG = -25;

/**
 * Clips exclus de la régie AUTOMATIQUE : locomotion (turn, walk),
 * assis (sit, stand-up), saluts (bow). Jouables uniquement sur
 * tag [gesture:x] explicite.
 */
const AUTO_EXCLUDE = [/^turn/, /^walk/, /^sit-/, /^stand-up$/, /^bow/, /-walk$/];

export function isAutoAllowed(tag: string): boolean {
  const entry = BY_TAG.get(tag);
  if (!entry || !entry.auto) return false;
  return !AUTO_EXCLUDE.some((re) => re.test(tag));
}

export function clipDuration(tag: string): number | null {
  return BY_TAG.get(tag)?.duree_s ?? null;
}

/** Pioche sans répétition immédiate (retourne l'unique élément tel quel). */
export function pickAvoid<T>(pool: readonly T[], avoid: T | null, rng: DirectorRng): T {
  if (pool.length === 1) return pool[0];
  let next = pool[Math.floor(rng() * pool.length)];
  let guard = 0;
  while (avoid !== null && next === avoid && guard++ < 8) {
    next = pool[Math.floor(rng() * pool.length)];
  }
  return next;
}

/** Beat de parole suivant (rotation sans répétition). */
export function nextBeat(lastBeat: string | null, rng: DirectorRng = Math.random): string {
  return pickAvoid(BEAT_POOL, lastBeat, rng);
}

interface KeywordRule {
  re: RegExp;
  tags: string[];
  board?: boolean;
  /** 1 beat sur 3 au plus (règle « ? », §2.3) : tirage rng() <= ratio. */
  maxRatio?: number;
  /** Ajoute 'clap' si promu par l'audit §2.6 (règle « bravo »). */
  addClapIfPromoted?: boolean;
  /** Ajoute 'wave' seulement s'il dure >= 1,6 s (règle « bonjour »). */
  addWaveIfLongEnough?: boolean;
}

// Règles ordonnées : 1er match gagne. NEXORA-FIX2 §§2.3/2C.5 :
// - « bravo » → well-done/encouraging SI promus, sinon repli beat Tier A ;
// - « oui|bien|… » → agree/nod (+ well-done si promu) ;
// - « ? » → think/hesitating SI promus (1 beat sur 3), sinon repli ;
// - « bonjour » → greet/hello (wave seulement s'il dure >= 1,6 s) ;
// - tableau → point-board/present-board SI promus, sinon repli (sans orientBoard).
// Note : « à bientôt » (attaque accentuée, \b inopérant) est maté sans
// frontière avant ; les autres alternatives gardent \b des deux côtés.
const KEYWORD_RULES: KeywordRule[] = [
  { re: /\b(au tableau|regarde|regardez|regarder|voici|look at the board)\b/i, tags: ['point-board', 'present-board'], board: true },
  { re: /\?/, tags: ['think', 'hesitating'], maxRatio: QUESTION_KEYWORD_RATIO },
  { re: /\b(bravo|félicitations|felicitations|congratulations)\b/i, tags: ['well-done', 'encouraging'], addClapIfPromoted: true },
  { re: /\b(oui|exactement|bien|d'accord|daccord|well done)\b/i, tags: ['agree', 'nod', 'well-done'] },
  { re: /\b(merci|thank you|thanks)\b/i, tags: ['thankful'] },
  { re: /\b(non|attention|erreur|error|wrong|careful|incorrect)\b/i, tags: ['head-shake'] },
  { re: /\b(bonjour|salut|hello|hi|bonsoir|coucou)\b/i, tags: ['greet', 'hello'], addWaveIfLongEnough: true },
  { re: /(\b(au revoir|goodbye|bye)\b|à bientôt)/i, tags: ['goodbye'] },
];

/** §2C.18 — gestes de salut (un seul par conversation avec speechfix). */
export const GREETING_TAGS: readonly string[] = ['greet', 'hello', 'wave'];

export interface BeatChoice {
  tag: string;
  /** Vrai → l'exécuteur peut orienter vers le tableau puis revenir. */
  orientBoard: boolean;
}

/**
 * Choisit le geste pour une phrase.
 * - Tag [gesture:x] explicite présent → null (priorité aux tags, joués par la couche tags).
 * - Sinon mot-clé (variante sans répétition immédiate), sinon beat rotatif.
 * - §2C.5 : règles à tags Tier B (bravo/?/tableau/oui+well-done) ne tirent que
 *   les clips PROMUS ; sans promu, repli sur la rotation Tier A (pas de silence).
 */
export function beatForSegment(
  text: string,
  opts?: { explicitGesture?: string | null; lastBeat?: string | null; rng?: DirectorRng; greetingDone?: boolean }
): BeatChoice | null {
  if (opts?.explicitGesture) return null;
  const rng = opts?.rng ?? Math.random;
  const lastBeat = opts?.lastBeat ?? null;
  const chatAllowed = (t: string): boolean =>
    isAutoAllowed(t) && (TIER_A_TAGS.includes(t) || isPromoted(t));
  for (const rule of KEYWORD_RULES) {
    if (!rule.re.test(text)) continue;
    // « ? » : 1 beat sur 3 au plus, sinon rotation de beats (§2.3).
    if (rule.maxRatio !== undefined && rng() > rule.maxRatio) continue;
    // §2C.18 : salut déjà fait dans la conversation -> règle ignorée (rotation de beats).
    // §2C.26 : au 2e salut, un signe de tête discret (jamais un grand geste de bras).
    if (opts?.greetingDone && rule.tags.some((t) => GREETING_TAGS.includes(t))) {
      return { tag: 'nod', orientBoard: false };
    }
    const tags = [...rule.tags];
    if (rule.addClapIfPromoted && isPromoted('clap')) tags.push('clap');
    if (rule.addWaveIfLongEnough && (clipDuration('wave') ?? 0) >= WAVE_MIN_DURATION_S) tags.push('wave');
    const allowed = tags.filter(chatAllowed);
    // §2C.5 : aucun promu → on ignore la règle (repli rotation Tier A).
    if (allowed.length === 0) continue;
    return { tag: pickAvoid(allowed, lastBeat, rng), orientBoard: rule.board ?? false };
  }
  return { tag: nextBeat(lastBeat, rng), orientBoard: false };
}

/** Découpe un texte en phrases (ponctuation FR/EN + retours ligne). */
export function splitPhrases(text: string): string[] {
  return text
    .split(/[.!?…\n]+|(?:\.\.\.)+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}
