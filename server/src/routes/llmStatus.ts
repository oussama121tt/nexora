import { config } from '../config.js';

export interface LlmStatus {
  status: 'ok';
  provider: string;
  model: string;
  mock: boolean;
  ready: boolean;
  reason: string | null;
}

/**
 * Statut LLM infaillible : ne jette jamais (toute erreur interne donne
 * 200 ready:false). `ready` distingue "fournisseur réel configuré" de
 * "mal configuré" ; `reason` nomme la variable manquante (existence seule,
 * jamais de valeur). Utilisé par index.ts et test-utils.ts (source unique).
 */
export function getLlmStatus(): LlmStatus {
  try {
    const provider = config.LLM_PROVIDER ?? 'mock';
    const isMock = provider === 'mock';
    const model = isMock
      ? 'mock-canned'
      : provider === 'anthropic'
        ? config.ANTHROPIC_MODEL
        : config.OPENAI_MODEL;
    let ready = true;
    let reason: string | null = null;
    if (isMock) {
      reason = 'demo-mode';
    } else if (provider === 'anthropic' && !config.ANTHROPIC_API_KEY) {
      ready = false;
      reason = 'missing ANTHROPIC_API_KEY';
    } else if ((provider === 'openai-compatible' || provider === 'groq') && !config.OPENAI_API_KEY) {
      ready = false;
      reason = 'missing OPENAI_API_KEY';
    }
    return { status: 'ok', provider, model, mock: isMock, ready, reason };
  } catch {
    return { status: 'ok', provider: 'unknown', model: 'unknown', mock: true, ready: false, reason: 'status-error' };
  }
}
