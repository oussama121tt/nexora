import { describe, it, expect, vi } from 'vitest';
import { Blackboard, QualityManager } from './Classroom.js';
import { MTOON_CONFIG, CLASSROOM_CONFIG } from '../config.js';

describe('Blackboard Component', () => {
  it('initializes with default lines and creates valid mesh and texture', () => {
    const blackboard = new Blackboard();
    expect(blackboard.getMesh()).toBeDefined();
    expect(blackboard.getTexture()).toBeDefined();
    expect(blackboard.getMesh().receiveShadow).toBe(true);
  });

  it('updates lines via setLines API', () => {
    const blackboard = new Blackboard();
    const newLines = ['Chapitre 1 : Vecteurs', '• Définition', '• Propriétés'];
    blackboard.setLines(newLines);
    expect(blackboard.getTargetLines()).toEqual(newLines);
    expect(blackboard.getAnimProgress()).toBe(0.0);
    blackboard.update(0.5);
    expect(blackboard.getAnimProgress()).toBeGreaterThan(0.0);
  });
});

describe('QualityManager', () => {
  it('manages quality levels and notifications', () => {
    const onQualityChange = vi.fn();
    const qm = new QualityManager('high', onQualityChange);

    expect(qm.getQuality()).toBe('high');
    qm.setQuality('medium');
    expect(qm.getQuality()).toBe('medium');
    expect(onQualityChange).toHaveBeenCalledWith('medium');

    qm.setQuality('low');
    expect(qm.getQuality()).toBe('low');
    expect(onQualityChange).toHaveBeenCalledWith('low');
  });

  it('ne descend que si FPS moyen < 24 sur 10 s (§3.5)', () => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    const onQualityChange = vi.fn();
    const qm = new QualityManager('high', onQualityChange);

    // 28 FPS pendant 10 s : pas de descente (seuil 24).
    for (let i = 0; i < Math.ceil(10.5 / 0.035); i++) qm.update(0.035);
    expect(qm.getQuality()).toBe('high');

    // 20 FPS pendant 10 s : descente high -> medium.
    for (let i = 0; i < Math.ceil(10.5 / 0.05); i++) qm.update(0.05);
    expect(qm.getQuality()).toBe('medium');
    expect(onQualityChange).toHaveBeenCalledWith('medium');
  });

  it('remonte si FPS moyen > 50 sur 10 s (§3.5)', () => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    const onQualityChange = vi.fn();
    const qm = new QualityManager('low', onQualityChange);
    for (let i = 0; i < Math.ceil(10.5 / (1 / 60)); i++) qm.update(1 / 60);
    expect(qm.getQuality()).toBe('medium');
  });
});

describe('MToon Presets Configuration', () => {
  it('defines presets A, B, and C with required volumetric and anime parameters', () => {
    const { presets } = MTOON_CONFIG;
    expect(presets.A).toBeDefined();
    expect(presets.B).toBeDefined();
    expect(presets.C).toBeDefined();

    for (const key of ['A', 'B', 'C'] as const) {
      const p = presets[key];
      expect(typeof p.shadingShiftFactor).toBe('number');
      expect(typeof p.shadingToonyFactor).toBe('number');
      expect(p.shadingToonyFactor).toBeGreaterThanOrEqual(0);
      expect(p.shadingToonyFactor).toBeLessThanOrEqual(1);
      expect(Array.isArray(p.parametricRimColorFactor)).toBe(true);
      expect(p.parametricRimColorFactor.length).toBe(3);
      expect(typeof p.parametricRimFresnelPowerFactor).toBe('number');
      expect(typeof p.parametricRimLiftFactor).toBe('number');
      expect(typeof p.rimLightingMixFactor).toBe('number');
      expect(typeof p.outlineWidthFactor).toBe('number');
    }

    // Preset B (progressive volume) should have softer toony factor than A
    expect(presets.B.shadingToonyFactor).toBeLessThan(presets.A.shadingToonyFactor);
    expect(presets.B.shadingShiftFactor).toBeLessThan(presets.A.shadingShiftFactor);
  });
});

describe('Classroom Configuration', () => {
  it('has valid classroom framing and parallax settings', () => {
    expect(CLASSROOM_CONFIG.enabled).toBe(true);
    // NEXORA-FINAL : tutrice au point tutor_spot (0,0,0), face à +Z (yaw 0).
    expect(CLASSROOM_CONFIG.avatarOffsetX).toBe(0);
    expect(CLASSROOM_CONFIG.avatarBodyYawDeg).toBe(0);
    expect(CLASSROOM_CONFIG.parallax.maxDriftX).toBe(0.15); // +-0.15m drift
    expect(CLASSROOM_CONFIG.parallax.maxDriftDeg).toBe(1.0); // +-1 deg
  });
});
