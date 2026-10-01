/// <reference types="vite/client" />

export const config = {
  GESTURES_ENABLED: false,
  modelPath: '/models/avatar.vrm',
  defaultLanguage: import.meta.env.VITE_DEFAULT_LANGUAGE || 'fr',
  maxHistoryTokens: parseInt(import.meta.env.VITE_MAX_HISTORY_TOKENS || '4000', 10),
  maxHistoryMessages: parseInt(import.meta.env.VITE_MAX_HISTORY_MESSAGES || '20', 10),
  apiBase: '/api',
  ttsMode: (import.meta.env.VITE_TTS_MODE || 'auto') as 'auto' | 'server' | 'browser'
};

export const IDLE_CONFIG = {
  breathingHz: 0.2,
  breathingAmplitudeDeg: 1,
  shoulderBreathingAmplitudeDeg: 0.7,
  headYawDeg: 3,
  headPitchDeg: 2,
  headRollDeg: 1,
  weightShiftMeters: 0.015,
  weightShiftHz: 0.125,
  headDamping: 5,
  blinkMinSeconds: 3,
  blinkMaxSeconds: 5,
  blinkDurationMs: 150,
  mouthAttackMs: 45,
  mouthReleaseMs: 110
} as const;