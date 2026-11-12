// FIX.2 (B1) — cadrage du plan tableau : zoom, décalage, contraintes (texte à droite, tutrice entière et à gauche).
import { describe, it, expect } from 'vitest';
import { planBoardView, computeBoardZoom, easeBoardFocus, stepBoardFocus, BOARD_FOCUS_MAX_ZOOM } from './boardFocusMath.js';

const base = {
  textLeft: 738,
  textRight: 1205,
  textHeight: 420,
  avatarLeft: 332,
  avatarRight: 681,
  freeLeft: 0,
  freeRight: 964,
  centerX: 720,
  availableHeight: 792,
  margin: 16,
  maxZoom: BOARD_FOCUS_MAX_ZOOM,
};

describe('planBoardView', () => {
  it('cas réel à 1440 : cadrage faisable, texte aligné à droite, tutrice entière à gauche du texte', () => {
    const v = planBoardView(base);
    expect(v.constrained).toBe(false);
    expect(v.zoom).toBeGreaterThanOrEqual(1);
    const c = 720;
    const textR = c + (base.textRight - c) * v.zoom + v.shift;
    const textL = c + (base.textLeft - c) * v.zoom + v.shift;
    const avR = c + (base.avatarRight - c) * v.zoom + v.shift;
    const avL = c + (base.avatarLeft - c) * v.zoom + v.shift;
    expect(textR).toBeLessThanOrEqual(964 - 16 + 1e-6);
    expect(textR).toBeCloseTo(964 - 16, 6);
    expect(avL).toBeGreaterThanOrEqual(16 - 1e-6);
    expect(avR).toBeLessThanOrEqual(textL - 16 + 1e-6);
  });

  it('le zoom ne dépasse jamais le maximum', () => {
    const v = planBoardView({ ...base, textRight: 800, textLeft: 720, avatarLeft: null, avatarRight: null, textHeight: 50 });
    expect(v.zoom).toBeLessThanOrEqual(BOARD_FOCUS_MAX_ZOOM + 1e-9);
  });

  it('sans tutrice connue : seul le texte est cadré (pas de contrainte d\'avatar)', () => {
    const v = planBoardView({ ...base, avatarLeft: null, avatarRight: null });
    expect(v.constrained).toBe(false);
    expect(v.zoom).toBeGreaterThanOrEqual(1);
  });

  it('texte trop haut pour la hauteur : le zoom baisse (jamais au-dessus de la hauteur)', () => {
    const v = planBoardView({ ...base, textHeight: 700, avatarLeft: null, avatarRight: null });
    expect(700 * v.zoom).toBeLessThanOrEqual(792 + 1e-6);
  });

  it('impossible à satisfaire : repli au zoom 1, texte aligné à droite, signalé', () => {
    const v = planBoardView({ ...base, avatarLeft: -2000, avatarRight: 2000 });
    expect(v.constrained).toBe(true);
    expect(v.zoom).toBe(1);
  });
});

describe('computeBoardZoom', () => {
  it('le texte tient dans la largeur libre, borné au maximum, jamais sous 1', () => {
    expect(computeBoardZoom(500, 300, 964, 800)).toBeLessThanOrEqual(BOARD_FOCUS_MAX_ZOOM);
    expect(computeBoardZoom(2000, 300, 964, 800)).toBe(1);
    expect(computeBoardZoom(0, 0, 964, 800)).toBe(1);
  });
});

describe('transition', () => {
  it('courbe douce : 0 au départ, 1 à l\'arrivée, progression monotone', () => {
    expect(easeBoardFocus(0)).toBe(0);
    expect(easeBoardFocus(1)).toBe(1);
    expect(easeBoardFocus(0.5)).toBeCloseTo(0.5, 6);
    expect(easeBoardFocus(0.25)).toBeLessThan(easeBoardFocus(0.5));
  });

  it('avance en 0,8 s vers la cible, puis s\'arrête', () => {
    let p = 0;
    for (let i = 0; i < 4; i++) p = stepBoardFocus(p, 1, 0.2);
    expect(p).toBeCloseTo(1, 6);
    for (let i = 0; i < 10; i++) p = stepBoardFocus(p, 0, 0.2);
    expect(p).toBe(0);
  });
});
