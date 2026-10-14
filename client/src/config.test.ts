import { describe, it, expect } from 'vitest';
import {
  config,
  FULL_BODY_MODEL_PATHS,
  TUTRICE_MPFB_MODEL_PATH,
  TUTRICE_NEXORA_MODEL_PATH,
  gestureAmplitudeFor,
  GESTURE_AMPLITUDE_DEFAULT,
  visemeGainFor,
  VISEME_GAIN_DEFAULT,
} from './config.js';

// Tâche NEXORA-FINAL — avatar unique : la tutrice.
describe('config modèle par défaut (NEXORA-FINAL)', () => {
  it('démarre sur tutrice_nexora.vrm', () => {
    expect(config.modelPath).toBe('/models/tutrice_nexora.vrm');
    expect(config.modelPath).toBe(TUTRICE_NEXORA_MODEL_PATH);
  });

  it('yaw correctif par modèle', () => {
    const yaw = config.MODEL_YAW_OFFSET_DEG as Record<string, number>;
    expect(yaw['/models/Untitled.vrm']).toBe(180);
    expect(yaw['/models/avatar.vrm']).toBe(0);
    expect(yaw['/models/tuteur_v2.vrm']).toBe(0);
    expect(yaw[TUTRICE_MPFB_MODEL_PATH]).toBe(0);
    expect(yaw[TUTRICE_NEXORA_MODEL_PATH]).toBe(0);
  });

  it('modèle inconnu → repli 0 (contrat ?? 0 de applyPoseYaw)', () => {
    const yaw = config.MODEL_YAW_OFFSET_DEG as Record<string, number>;
    expect(yaw['/models/inexistant.vrm'] ?? 0).toBe(0);
  });
});

// Tâche NEXORA-FINAL — listes fonctionnelles réduites à la tutrice unique.
// (La table yaw garde des replis historiques ; un ?model= inconnu est ignoré.)
describe('constante unique du modèle tutrice (NEXORA-FINAL)', () => {
  it('TUTRICE_NEXORA_MODEL_PATH vaut le chemin attendu', () => {
    expect(TUTRICE_NEXORA_MODEL_PATH).toBe('/models/tutrice_nexora.vrm');
  });

  it('toutes les listes fonctionnelles ne contiennent que la tutrice', () => {
    expect(config.GESTURE_LIBRARY_PATHS).toEqual([TUTRICE_NEXORA_MODEL_PATH]);
    expect(FULL_BODY_MODEL_PATHS).toEqual([TUTRICE_NEXORA_MODEL_PATH]);
    expect(Object.keys(config.MODEL_YAW_OFFSET_DEG)).toContain(TUTRICE_NEXORA_MODEL_PATH);
  });
});

// Tâche C5 LOT 1B — amplitude des gestes par modèle.
describe('amplitude des gestes par modèle (C5 LOT 1B)', () => {
  it('MPFB 0,85 (blazer ajusté)', () => {
    expect(gestureAmplitudeFor(TUTRICE_MPFB_MODEL_PATH)).toBe(0.85);
  });

  it('défaut 1,0 (tuteur_v2 et modèles inconnus)', () => {
    expect(GESTURE_AMPLITUDE_DEFAULT).toBe(1.0);
    expect(gestureAmplitudeFor('/models/tuteur_v2.vrm')).toBe(1.0);
    expect(gestureAmplitudeFor('/models/inexistant.vrm')).toBe(1.0);
  });
});

// Tâche C5 LOT 2A — gain des visèmes par modèle.
describe('gain des visèmes par modèle (C5 LOT 2A)', () => {
  it('MPFB 1,4 (bouche lisible)', () => {
    expect(visemeGainFor(TUTRICE_MPFB_MODEL_PATH)).toBe(1.4);
  });

  it('défaut 1,0 (tuteur_v2 et modèles inconnus)', () => {
    expect(VISEME_GAIN_DEFAULT).toBe(1.0);
    expect(visemeGainFor('/models/tuteur_v2.vrm')).toBe(1.0);
    expect(visemeGainFor('/models/inexistant.vrm')).toBe(1.0);
  });
});
