import { describe, it, expect } from 'vitest';
import { bindingReport } from './ClipBinding.js';

// Les 54 os humanoïdes déclarés par les 102 clips vrm1 (wave.vrma, spec 1.0)
// et les 52 os de tutrice_mpfb.vrm (identiques moins leftEye/rightEye :
// lookAt de type expression, sans os d'yeux — vérifié C4 par parse GLB).
const CLIP_BONES_54 = [
  'chest', 'head', 'hips', 'neck', 'spine', 'upperChest',
  'leftEye', 'rightEye',
  'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand',
  'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes',
  'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes',
  'leftThumbProximal', 'leftThumbMetacarpal', 'leftThumbDistal',
  'leftIndexProximal', 'leftIndexIntermediate', 'leftIndexDistal',
  'leftMiddleProximal', 'leftMiddleIntermediate', 'leftMiddleDistal',
  'leftRingProximal', 'leftRingIntermediate', 'leftRingDistal',
  'leftLittleProximal', 'leftLittleIntermediate', 'leftLittleDistal',
  'rightThumbProximal', 'rightThumbMetacarpal', 'rightThumbDistal',
  'rightIndexProximal', 'rightIndexIntermediate', 'rightIndexDistal',
  'rightMiddleProximal', 'rightMiddleIntermediate', 'rightMiddleDistal',
  'rightRingProximal', 'rightRingIntermediate', 'rightRingDistal',
  'rightLittleProximal', 'rightLittleIntermediate', 'rightLittleDistal',
];
const TUTRICE_BONES_52 = CLIP_BONES_54.filter((b) => b !== 'leftEye' && b !== 'rightEye');

describe('bindingReport (C5 LOT 1A)', () => {
  it('listes de référence : 54 os clip, 52 os tutrice', () => {
    expect(CLIP_BONES_54.length).toBe(54);
    expect(TUTRICE_BONES_52.length).toBe(52);
  });

  it('tutrice_mpfb : 52/54 liées (96,3 %), seuls les yeux manquent', () => {
    const r = bindingReport(CLIP_BONES_54, new Set(TUTRICE_BONES_52));
    expect(r.total).toBe(54);
    expect(r.bound).toBe(52);
    expect(r.pct).toBe(96.3);
    expect(r.unbound).toEqual(['leftEye', 'rightEye']);
  });

  it('tuteur_v2 : 100 % (mêmes 54 os)', () => {
    const r = bindingReport(CLIP_BONES_54, new Set(CLIP_BONES_54));
    expect(r.total).toBe(54);
    expect(r.bound).toBe(54);
    expect(r.pct).toBe(100);
    expect(r.unbound).toEqual([]);
  });

  it('clip sans piste os → 100 %', () => {
    const r = bindingReport([], new Set(['hips']));
    expect(r.total).toBe(0);
    expect(r.pct).toBe(100);
  });

  it('doublons et ordre sans effet', () => {
    const r = bindingReport(['b', 'a', 'b'], ['a', 'b', 'c']);
    expect(r.total).toBe(2);
    expect(r.pct).toBe(100);
  });
});
