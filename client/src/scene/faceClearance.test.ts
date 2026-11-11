import { describe, it, expect } from 'vitest';
import { faceShiftPx, clampShiftPx } from './faceClearance.js';

const canvas = { left: 0, top: 0, width: 1440, height: 900 };
// Chat à droite, 460 px de large (plan large, ≥ 1024 px).
const chat = { left: 964, top: 16, width: 460, height: 868 };

describe('faceShiftPx (dégagement du visage)', () => {
  it('ne bouge rien quand la tête est hors du chat (cas 1440 px)', () => {
    expect(faceShiftPx({ x: 880, y: 167 }, canvas, chat)).toBe(0);
  });

  it('décale la tête recouverte vers le centre de la zone libre à gauche du chat', () => {
    // zone libre 0..964, centre 482 : tête à 1000 → décalage 518 (la vue glisse à droite)
    expect(faceShiftPx({ x: 1000, y: 300 }, canvas, chat)).toBeCloseTo(518, 6);
  });

  it('ne fait rien sans chat visible ou sans tête', () => {
    expect(faceShiftPx(null, canvas, chat)).toBe(0);
    expect(faceShiftPx({ x: 1000, y: 300 }, canvas, null)).toBe(0);
    expect(faceShiftPx({ x: 1000, y: 300 }, canvas, { ...chat, width: 0 })).toBe(0);
  });

  it('borne le décalage pour garder la boîte de l\'avatar dans le canvas', () => {
    // décalage souhaité 351 px, bbox à 279 px du bord : on ne décale que de 279 px
    expect(clampShiftPx(351, 279, 0)).toBe(279);
    expect(clampShiftPx(100, 279, 0)).toBe(100);
    expect(clampShiftPx(351, null, 0)).toBe(351);
    expect(clampShiftPx(351, -10, 0)).toBe(0);
  });

  it('reste hors périmètre pour un chat en colonne (étroit, en bas)', () => {
    const narrowCanvas = { left: 0, top: 0, width: 390, height: 844 };
    const bottomChat = { left: 8, top: 560, width: 374, height: 276 };
    expect(faceShiftPx({ x: 200, y: 600 }, narrowCanvas, bottomChat)).toBe(0);
  });
});
