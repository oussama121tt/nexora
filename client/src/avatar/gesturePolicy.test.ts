import { describe, expect, it } from 'vitest';
import catalog from './gestures.vrm1.json';
import { PROMOTED_TIER_B, TIER_A_TAGS, getTier, isBlocked, isLlmAllowed, isPlayable } from './gesturePolicy.js';

/** NEXORA-FIX2 §2.3 — politique : BLOQUÉS = debug uniquement. */
const KNOWN = new Set((catalog as { balise: string }[]).map((e) => e.balise));

describe('gesturePolicy §2.3', () => {
  it.each([
    'thumbs-up', 'applause', 'joyful-jump', 'terrified', 'rejected',
    'sad-walk', 'walk', 'walk-start', 'turn', 'turn-left', 'turn-right',
    'sit-idle', 'sit-talk', 'sit-down', 'stand-up', 'excited', 'excited2',
    'victory', 'victory2', 'shocked', 'disappointed', 'bashful',
    'look-around', 'looking-around', 'looking-down', 'yawn', 'laughing',
    'sad-idle', 'sad-idle2', 'cheering', 'bow', 'bow-informal', 'refuse',
    'agree2', 'annoyed-shake', 'talk-phone', 'point-forward',
  ])('BLOQUÉ : %s (chat non, debug oui)', (tag) => {
    expect(isBlocked(tag)).toBe(true);
    expect(isPlayable(tag, 'chat')).toBe(false);
    expect(isPlayable(tag, 'debug')).toBe(true);
  });

  it('Tier A : jouable en chat (tous existent au catalogue)', () => {
    for (const tag of TIER_A_TAGS) {
      expect(KNOWN.has(tag)).toBe(true);
      expect(isPlayable(tag, 'chat')).toBe(true);
      expect(getTier(tag, (t) => KNOWN.has(t))).toBe('A');
    }
  });

  it('Tier B : talk non promu (audit §2.6 en attente)', () => {
    expect(getTier('talk', (t) => KNOWN.has(t))).toBe('B');
    expect(getTier('wave', (t) => KNOWN.has(t))).toBe('B');
  });

  it('inconnu → unknown', () => {
    expect(getTier('danse-macabre', (t) => KNOWN.has(t))).toBe('unknown');
  });

  it('chemin LLM §2B.5 : Tier A oui, Tier B non promu non, BLOQUÉ non (M5 hello-hand)', () => {
    const known = (t: string): boolean => KNOWN.has(t);
    expect(isLlmAllowed('agree', known)).toBe(true);
    expect(isLlmAllowed('hello-hand', known)).toBe(false);
    expect(isLlmAllowed('thumbs-up', known)).toBe(false);
    expect(isLlmAllowed('danse-macabre', known)).toBe(true);
  });

  it('promu → accepté en LLM (PROMOTED_TIER_B)', () => {
    const known = (t: string): boolean => KNOWN.has(t);
    expect(isLlmAllowed('talk3', known)).toBe(false);
    PROMOTED_TIER_B.push('talk3');
    try {
      expect(getTier('talk3', known)).toBe('A');
      expect(isLlmAllowed('talk3', known)).toBe(true);
    } finally {
      PROMOTED_TIER_B.splice(PROMOTED_TIER_B.indexOf('talk3'), 1);
    }
  });
});
