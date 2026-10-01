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