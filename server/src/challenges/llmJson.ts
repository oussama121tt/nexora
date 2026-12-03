// DEFI.1 — appel NON diffusé au LLM, réponse JSON attendue (génération des défis). Séparé du tuteur : réponse
// longue (plusieurs centaines de mots), délai long (LLM local sur CPU), température basse.
// En mode mock (ou fournisseur sans ce mode), AUCUN générateur : la génération est refusée, jamais simulée.
import OpenAI from 'openai';
import { config } from '../config.js';
import type { LLMMessage } from '../providers/llm/types.js';
import { redactSecrets } from '../providers/llm/resilience.js';
import { keepAliveField } from '../providers/llm/keepAlive.js';

export interface JsonLlm {
  provider: string;
  model: string;
  /** Texte brut renvoyé par le modèle (censé être un objet JSON). Lève une erreur si l'appel échoue. */
  complete(messages: LLMMessage[], opts?: { maxTokens?: number; signal?: AbortSignal }): Promise<string>;
}

export class LlmCallError extends Error {}

/**
 * Appel JSON vers un fournisseur compatible OpenAI, pour un modèle et un délai donnés ; null avec la raison si aucun
 * vrai LLM n'est configuré. Partagé par la génération des défis et l'agent d'évaluation.
 */
export function jsonLlmFor(model: string, timeoutMs: number, purpose: string, temperature = 0.4): { llm: JsonLlm | null; reason: string | null } {
  const provider = config.LLM_PROVIDER;
  if (provider === 'mock') return { llm: null, reason: `Aucun LLM réel n’est configuré (LLM_PROVIDER=mock) : ${purpose} n’est pas disponible.` };
  if (provider === 'anthropic') return { llm: null, reason: `${purpose} n’est disponible qu’avec un fournisseur compatible OpenAI (par exemple Ollama).` };
  if (!config.OPENAI_API_KEY) return { llm: null, reason: 'OPENAI_API_KEY absente : le LLM n’est pas joignable.' };
  const client = new OpenAI({ apiKey: config.OPENAI_API_KEY, baseURL: config.OPENAI_BASE_URL, timeout: timeoutMs, maxRetries: 0 });
  return {
    reason: null,
    llm: {
      provider,
      model,
      async complete(messages, opts = {}) {
        try {
          const r = await client.chat.completions.create({
            model,
            messages: messages.map((m) => ({ role: m.role, content: m.content })),
            temperature,
            max_tokens: opts.maxTokens ?? 1400,
            response_format: { type: 'json_object' },
            ...keepAliveField(config.OPENAI_BASE_URL, config.LLM_KEEP_ALIVE),
          }, { signal: opts.signal });
          return r.choices[0]?.message?.content ?? '';
        } catch (err) {
          throw new LlmCallError(redactSecrets(err instanceof Error ? err.message : String(err)));
        }
      },
    },
  };
}

/** Générateur des défis : CHALLENGE_LLM_MODEL (sinon OPENAI_MODEL), délai long. */
export function challengeLlmFromConfig(): { llm: JsonLlm | null; reason: string | null } {
  return jsonLlmFor(config.CHALLENGE_LLM_MODEL ?? config.OPENAI_MODEL, config.CHALLENGE_LLM_TIMEOUT_MS, 'la génération de défis');
}
