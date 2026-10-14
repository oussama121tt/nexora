/**
 * NEXORA-FIX2 §2.3 — politique des gestes (pur, testable, sans three.js/DOM).
 *
 * - BLOQUÉS : ni en auto, ni en balise explicite venant du chat (applause
 *   inclus) ; jouables uniquement source = 'debug' (?debug=anim).
 * - TIER A : autorisés tout de suite (chat/auto + explicite).
 * - TIER B : tous les autres clips non bloqués ; promus en Tier A seulement
 *   si l'audit v3b passe aux deux seeds (PROMOTED_TIER_B, §2C.5).
 */
export type GestureSource = 'chat' | 'debug';
export type GestureTier = 'A' | 'B' | 'blocked' | 'unknown';

/** Clips BLOQUÉS (noms exacts + tout sit-* + stand-up). */
const BLOCKED_EXACT: ReadonlySet<string> = new Set([
  'thumbs-up', 'applause', 'joyful-jump', 'terrified', 'rejected',
  'sad-walk', 'walk', 'walk-start', 'turn', 'turn-left', 'turn-right',
  'stand-up', 'excited', 'excited2', 'victory', 'victory2', 'shocked',
  'disappointed', 'bashful', 'look-around', 'looking-around', 'looking-down',
  'yawn', 'laughing', 'sad-idle', 'sad-idle2', 'cheering', 'bow',
  'bow-informal', 'refuse', 'agree2', 'annoyed-shake', 'talk-phone',
  'point-forward',
]);

/** TIER A — autorisés tout de suite (§2.3). */
export const TIER_A_TAGS: readonly string[] = [
  'idle-base', 'idle', 'happy-idle', 'gesturing2', 'presenting', 'encouraging',
  'greet', 'hello', 'goodbye', 'nod', 'nodding', 'agree', 'head-shake',
  'confused', 'point', 'point-right', 'point-down', 'dismissing',
  'frustrated', 'thankful',
  // §2C.8 : point-up retiré (Tier B non promu, debug seulement) — motif
  // d'audit « bras précoce 82° » aux deux seeds (seuil 70°).
];

const TIER_A = new Set<string>(TIER_A_TAGS);

/**
 * Tier B promus en A par l'audit v3b §2C.5 (PASS aux DEUX seeds 7 et 11,
 * navigateur headless SwiftShader, dt fixe 1/30 : 0 scintillement,
 * schedMax 3, main <= 3.4 m/s, tête monde dans les bornes +4°) :
 * well-done, hesitating, present-board. Non promus (FAIL aux 2 seeds) :
 * point-board (yaw monde -50.1° vs 49° tableau) et think (roll 23.3° vs
 * 16°) — la régie garde le repli Tier A (Director) et le refus LLM.
 */
export const PROMOTED_TIER_B: string[] = ['well-done', 'hesitating', 'present-board'];

export function isBlocked(tag: string): boolean {
  return BLOCKED_EXACT.has(tag) || tag.startsWith('sit-');
}

export function getTier(tag: string, known: (t: string) => boolean): GestureTier {
  if (isBlocked(tag)) return 'blocked';
  if (!known(tag)) return 'unknown';
  if (TIER_A.has(tag) || PROMOTED_TIER_B.includes(tag)) return 'A';
  return 'B';
}

/** Un clip BLOQUÉ ne se joue que pour source = 'debug' (§2.3). */
export function isPlayable(tag: string, source: GestureSource): boolean {
  if (isBlocked(tag)) return source === 'debug';
  return true;
}

export function isPromoted(tag: string): boolean {
  return PROMOTED_TIER_B.includes(tag);
}

/**
 * NEXORA-FIX2 §2B.3 — le chemin explicite venant du LLM (TagParser)
 * n'accepte que Tier A + clips promus (+ tags inconnus au catalogue :
 * transmis, la bibliothèque les ignore en journalisant). Les BLOQUÉS et les
 * Tier B non promus demandés par le LLM sont refusés (ex. hello-hand, M5).
 * La régie Director (curatée, ratios) garde ses choix validés.
 */
export function isLlmAllowed(tag: string, known: (t: string) => boolean): boolean {
  if (isBlocked(tag)) return false;
  if (!known(tag)) return true;
  if (TIER_A.has(tag) || isPromoted(tag)) return true;
  return false;
}

/** wave ne joue via « bonjour » que s'il dure >= 1,6 s (0,53 s réel : exclu). */
export const WAVE_MIN_DURATION_S = 1.6;
/** « ? » → think/hesitating 1 beat sur 3 au plus. */
export const QUESTION_KEYWORD_RATIO = 1 / 3;
