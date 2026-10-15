import { describe, it, expect, vi } from 'vitest';
import { readRenderMode, readQualityParam, tierSettings, autoStep } from './RenderMode';
import { QualityManager } from './Classroom.js';

describe('RenderMode — ?render=', () => {
  it('direct par défaut, legacy explicite', () => {
    expect(readRenderMode(null)).toBe('direct');
    expect(readRenderMode('')).toBe('direct');
    expect(readRenderMode('?render=direct')).toBe('direct');
    expect(readRenderMode('?debug=1&render=legacy')).toBe('legacy');
    expect(readRenderMode('?render=x')).toBe('direct');
  });
});

describe('RenderMode — ?quality= (verrouillage)', () => {
  it('direct : valeur explicite verrouillée, absente ou invalide non verrouillée', () => {
    expect(readQualityParam('?quality=ultra', 'direct', 'high')).toEqual({ level: 'ultra', locked: true });
    expect(readQualityParam('?quality=medium', 'direct', 'high')).toEqual({ level: 'medium', locked: true });
    expect(readQualityParam('', 'direct', 'high')).toEqual({ level: 'high', locked: false });
    expect(readQualityParam('?quality=foo', 'direct', 'high')).toEqual({ level: 'high', locked: false });
    expect(readQualityParam(null, 'direct', 'high')).toEqual({ level: 'high', locked: false });
  });

  it('legacy : jamais verrouillé, ultra = high', () => {
    expect(readQualityParam('?quality=medium', 'legacy', 'high')).toEqual({ level: 'medium', locked: false });
    expect(readQualityParam('?quality=ultra', 'legacy', 'high')).toEqual({ level: 'high', locked: false });
  });
});

describe('RenderMode — paliers', () => {
  it('legacy : high = composer + bokeh + bloom + vignette, ombres 2048 ; medium = composer + vignette, 1024', () => {
    expect(tierSettings('legacy', 'high')).toMatchObject({ composer: true, bokeh: true, bloom: true, vignettePass: true, vignetteCss: false, shadowMapSize: 2048, fillRim: true });
    expect(tierSettings('legacy', 'medium')).toMatchObject({ composer: true, bokeh: false, bloom: false, vignettePass: true, shadowMapSize: 1024, fillRim: true });
  });

  it('direct : ultra = ancien high ; high / medium sans composer, vignette CSS, ombres 2048 / 1024', () => {
    expect(tierSettings('direct', 'ultra')).toEqual(tierSettings('legacy', 'high'));
    expect(tierSettings('direct', 'high')).toEqual({ composer: false, bokeh: false, bloom: false, vignettePass: false, vignetteCss: true, shadowMapSize: 2048, fillRim: true });
    expect(tierSettings('direct', 'medium')).toEqual({ composer: false, bokeh: false, bloom: false, vignettePass: false, vignetteCss: true, shadowMapSize: 1024, fillRim: true });
  });

  it('low identique dans les deux modes (sans ombres, sans fill/rim, sans vignette)', () => {
    expect(tierSettings('direct', 'low')).toEqual(tierSettings('legacy', 'low'));
    expect(tierSettings('direct', 'low')).toMatchObject({ composer: false, shadowMapSize: null, fillRim: false, vignetteCss: false, vignettePass: false });
  });

  it('auto : ultra descend vers high, jamais atteint en remontée', () => {
    expect(autoStep('ultra', 'down')).toBe('high');
    expect(autoStep('high', 'down')).toBe('medium');
    expect(autoStep('medium', 'down')).toBe('low');
    expect(autoStep('low', 'down')).toBeNull();
    expect(autoStep('low', 'up')).toBe('medium');
    expect(autoStep('medium', 'up')).toBe('high');
    expect(autoStep('high', 'up')).toBeNull();
  });
});

describe('QualityManager — verrouillage (§2C.13)', () => {
  it('verrouillé : aucune descente même à 10 FPS', () => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    const onChange = vi.fn();
    const qm = new QualityManager('high', onChange, true);
    for (let i = 0; i < Math.ceil(30 / 0.1); i++) qm.update(0.1);
    expect(qm.getQuality()).toBe('high');
    expect(qm.isLocked()).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('non verrouillé : descente high -> medium (seuils inchangés)', () => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    const qm = new QualityManager('high', vi.fn());
    for (let i = 0; i < Math.ceil(10.5 / 0.05); i++) qm.update(0.05);
    expect(qm.getQuality()).toBe('medium');
  });

  it('ultra non verrouillé : descend vers high ; remontée plafonnée à high', () => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    const qm = new QualityManager('ultra', vi.fn());
    for (let i = 0; i < Math.ceil(10.5 / 0.05); i++) qm.update(0.05);
    expect(qm.getQuality()).toBe('high');
    for (let i = 0; i < Math.ceil(31 / (1 / 60)); i++) qm.update(1 / 60);
    expect(qm.getQuality()).toBe('high');
  });
});
