// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  SYNCED_EXPRESSION_NAMES,
  resolveNativeExpression,
} from './AvatarController.js';

// Presets natifs de tuteur_v2.vrm (VRM 1.0, vérifiés à l'import du modèle).
// tutrice_mpfb.vrm (VRM 1.0, spec 1.0) déclare les 18 mêmes presets (vérifié par
// parse du chunk JSON du .vrm : aa/ih/ou/ee/oh, blink/blinkLeft/blinkRight,
// happy/angry/sad/relaxed/surprised/neutral, lookUp/lookDown/lookLeft/lookRight).
// La synchro native (SYNCED_EXPRESSION_NAMES + resolveNativeExpression, whitelist
// via nativeExpressionNames au chargement) fonctionne donc à l'identique.
const VRM1_PRESETS = new Set([
  'aa', 'ih', 'ou', 'ee', 'oh',
  'blink', 'blinkLeft', 'blinkRight',
  'happy', 'angry', 'sad', 'relaxed', 'surprised', 'neutral',
  'lookUp', 'lookDown', 'lookLeft', 'lookRight',
]);

// Untitled.vrm (VRM 0.x) : 17 groupes déclarés mais 0 binds ; le hook natif
// reste muet. On modélise le cas "aucun preset utilisable" par un set vide,
// et un cas VRM 0.x hypothétique avec presets courts ('a', 'joy', ...).
const VRM0_EMPTY = new Set<string>();
const VRM0_SHORT = new Set(['a', 'i', 'u', 'e', 'o', 'blink', 'joy', 'neutral']);

describe('resolveNativeExpression (VRM 1.0)', () => {
  it('mappe les 5 visèmes vers les presets VRM 1.0', () => {
    for (const v of ['aa', 'ih', 'ou', 'ee', 'oh']) {
      expect(resolveNativeExpression(v, VRM1_PRESETS)).toBe(v);
    }
  });

  it('mappe blink et les émotions VRM 1.0', () => {
    for (const e of ['blink', 'happy', 'angry', 'sad', 'relaxed', 'surprised', 'neutral']) {
      expect(resolveNativeExpression(e, VRM1_PRESETS)).toBe(e);
    }
  });

  it('laisse passer regard et clignements latéraux (C5 LOT 2B : regard vivant)', () => {
    for (const e of ['blinkLeft', 'blinkRight', 'lookUp', 'lookDown', 'lookLeft', 'lookRight']) {
      expect(resolveNativeExpression(e, VRM1_PRESETS)).toBe(e);
    }
  });

  it("rejette 'close' (bilabial interne, aucun preset natif)", () => {
    expect(resolveNativeExpression('close', VRM1_PRESETS)).toBeNull();
  });
});

describe('ancien comportement VRM 0.x préservé', () => {
  it('reste muet quand le modèle ne déclare rien (Untitled)', () => {
    for (const name of SYNCED_EXPRESSION_NAMES) {
      expect(resolveNativeExpression(name, VRM0_EMPTY)).toBeNull();
    }
  });

  it("ne mappe pas les noms 1.0 vers les presets courts 0.x ('aa' !== 'a')", () => {
    expect(resolveNativeExpression('aa', VRM0_SHORT)).toBeNull();
    expect(resolveNativeExpression('happy', VRM0_SHORT)).toBeNull();
    // seuls les noms exacts passent (blink/neutral existent aussi en 0.x)
    expect(resolveNativeExpression('blink', VRM0_SHORT)).toBe('blink');
  });
});
