/**
 * NEXORA-SERVEUR — Module de résilience partagé pour les fournisseurs LLM
 *
 * Exporte :
 * - redactSecrets(text) : masque clés d'API (sk-..., Bearer ...) et secrets configurés
 * - sanitizeLlmError(error) : transforme toute exception en { code, error } sans fuite
 * - createThinkFilter() : filtre à état streamant pour balises <think>...</think>
 * - withIdleTimeout() : chien de garde surveillant premier token et inactivité
 */

import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../../config.js';
import type { LLMStreamChunk } from './types.js';

export type LlmErrorCode =
  | 'LLM_NOT_CONFIGURED'
  | 'LLM_AUTH'
  | 'LLM_RATE_LIMITED'
  | 'LLM_UNAVAILABLE'
  | 'LLM_TIMEOUT'
  | 'LLM_EMPTY_RESPONSE'
  | 'LLM_STREAM_ERROR';

export interface SanitizedError {
  code: LlmErrorCode;
  error: string;
}

const ERROR_MESSAGES: Record<LlmErrorCode, string> = {
  LLM_NOT_CONFIGURED: "Le tuteur n'est pas correctement configuré.",
  LLM_AUTH: "Le tuteur n'est pas correctement configuré.",
  LLM_RATE_LIMITED: 'Trop de demandes, réessaie dans quelques secondes.',
  LLM_UNAVAILABLE: 'Le tuteur est momentanément indisponible.',
  LLM_TIMEOUT: 'Le tuteur met trop de temps à répondre. Réessaie dans un instant.',
  LLM_EMPTY_RESPONSE: "Je n'ai pas réussi à formuler de réponse, peux-tu reformuler ?",
  LLM_STREAM_ERROR: 'Une erreur est survenue pendant la génération.'
};

/**
 * Masque les clés d'API et secrets connus dans une chaîne.
 */
export function redactSecrets(text: string): string {
  if (!text) return '';
  let result = text;

  // Masquer clés configurées
  const knownSecrets = [
    config.OPENAI_API_KEY,
    config.ANTHROPIC_API_KEY,
    config.ELEVENLABS_API_KEY
  ].filter(Boolean) as string[];

  for (const secret of knownSecrets) {
    result = result.replaceAll(secret, '[redacted]');
  }

  // Masquer motifs génériques de secrets (sk-..., Bearer ..., etc.)
  result = result.replace(/sk-[A-Za-z0-9_-]{8,}/gi, '[redacted]');
  result = result.replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]');
  result = result.replace(/xi-api-key['"]?\s*:\s*['"]?[A-Za-z0-9_-]+['"]?/gi, 'xi-api-key: [redacted]');

  return result;
}


/**
 * Erreur spécifique pour une réponse vide ou entièrement filtrée dans think.
 */
export function emptyResponseError(): SanitizedError {
  return {
    code: 'LLM_EMPTY_RESPONSE',
    error: ERROR_MESSAGES.LLM_EMPTY_RESPONSE
  };
}

/**
 * Mappe n'importe quelle erreur d'appel LLM vers un code et un message générique en français.
 * Ne reflète JAMAIS les détails techniques ni le message brut amont.
 *
 * Ordre de décision strict :
 * (i) Statut numérique (status ou statusCode)
 * (ii) Nom ou code d'erreur (name, code, y compris error.cause.code)
 * (iii) Regex avec bornes de mots (\b401\b, etc.) seulement si aucun statut ni code
 */
/**
 * Extrait récursivement (jusqu'à 4 niveaux) les codes d'erreur et noms de la chaîne des causes
 * (y compris error.cause, cause.cause, et AggregateError.errors).
 */
function collectCausesInfo(error: unknown, depth = 0, maxDepth = 4): { codes: Set<string>; names: Set<string> } {
  const codes = new Set<string>();
  const names = new Set<string>();

  if (!error || typeof error !== 'object' || depth >= maxDepth) {
    return { codes, names };
  }

  const errObj = error as Record<string, unknown>;

  if (typeof errObj.code === 'string') codes.add(errObj.code);
  if (typeof errObj.name === 'string') names.add(errObj.name);

  // Parcourir error.cause
  if (errObj.cause) {
    const sub = collectCausesInfo(errObj.cause, depth + 1, maxDepth);
    sub.codes.forEach(c => codes.add(c));
    sub.names.forEach(n => names.add(n));
  }

  // Parcourir AggregateError.errors
  if (Array.isArray(errObj.errors)) {
    for (const subErr of errObj.errors) {
      const sub = collectCausesInfo(subErr, depth + 1, maxDepth);
      sub.codes.forEach(c => codes.add(c));
      sub.names.forEach(n => names.add(n));
    }
  }

  return { codes, names };
}

/**
 * Mappe n'importe quelle erreur d'appel LLM vers un code et un message générique en français.
 * Ne reflète JAMAIS les détails techniques ni le message brut amont.
 *
 * Ordre de décision strict :
 * (i) Statut numérique (status ou statusCode)
 * (ii) Classes SDK (instanceof OpenAI / Anthropic) ou codes/noms dans la chaîne des causes (4 niveaux)
 * (iii) Motifs de texte avec bornes de mot (\b) seulement si aucun statut ni code n'est disponible
 */
export function sanitizeLlmError(error: unknown): SanitizedError {
  if (!error) {
    return {
      code: 'LLM_STREAM_ERROR',
      error: ERROR_MESSAGES.LLM_STREAM_ERROR
    };
  }

  const errObj = typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const status = Number(errObj.status || errObj.statusCode || 0);

  // (i) Statut numérique en premier
  if (status > 0) {
    if (status === 401 || status === 403) {
      return { code: 'LLM_AUTH', error: ERROR_MESSAGES.LLM_AUTH };
    }
    if (status === 429) {
      return { code: 'LLM_RATE_LIMITED', error: ERROR_MESSAGES.LLM_RATE_LIMITED };
    }
    if (status >= 500 && status < 600) {
      return { code: 'LLM_UNAVAILABLE', error: ERROR_MESSAGES.LLM_UNAVAILABLE };
    }
    if (status >= 400 && status < 500) {
      return { code: 'LLM_STREAM_ERROR', error: ERROR_MESSAGES.LLM_STREAM_ERROR };
    }
  }

  // (ii) Classes SDK directes (instanceof OpenAI & Anthropic SDKs)
  if (
    error instanceof OpenAI.APIConnectionTimeoutError ||
    error instanceof OpenAI.APIUserAbortError ||
    error instanceof Anthropic.APIConnectionTimeoutError ||
    error instanceof Anthropic.APIUserAbortError
  ) {
    return { code: 'LLM_TIMEOUT', error: ERROR_MESSAGES.LLM_TIMEOUT };
  }

  if (
    error instanceof OpenAI.APIConnectionError ||
    error instanceof Anthropic.APIConnectionError
  ) {
    return { code: 'LLM_UNAVAILABLE', error: ERROR_MESSAGES.LLM_UNAVAILABLE };
  }

  // Inspection récursive de la chaîne des causes (jusqu'à 4 niveaux)
  const { codes, names } = collectCausesInfo(error);

  const timeoutCodes = ['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'];
  if (
    names.has('AbortError') ||
    names.has('TimeoutError') ||
    names.has('APIConnectionTimeoutError') ||
    names.has('APIUserAbortError') ||
    timeoutCodes.some(c => codes.has(c))
  ) {
    return { code: 'LLM_TIMEOUT', error: ERROR_MESSAGES.LLM_TIMEOUT };
  }

  const networkCodes = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET'];
  if (
    names.has('APIConnectionError') ||
    networkCodes.some(c => codes.has(c))
  ) {
    return { code: 'LLM_UNAVAILABLE', error: ERROR_MESSAGES.LLM_UNAVAILABLE };
  }

  // (iii) Seulement si aucun statut ni code n'est disponible : motifs de texte
  const rawMessage = String(errObj.message || String(error));

  if (/\b(?:timeout|timed\s*out|abort(?:ed)?)\b/i.test(rawMessage)) {
    return { code: 'LLM_TIMEOUT', error: ERROR_MESSAGES.LLM_TIMEOUT };
  }

  // Repli messages de connexion
  if (
    rawMessage === 'Connection error.' ||
    rawMessage.includes('fetch failed') ||
    /\b(?:500|502|503|504|econnrefused|enotfound|econnreset)\b/i.test(rawMessage)
  ) {
    return { code: 'LLM_UNAVAILABLE', error: ERROR_MESSAGES.LLM_UNAVAILABLE };
  }

  if (/\b(?:401|403|unauthorized|forbidden|invalid[_\s]api[_\s]key)\b/i.test(rawMessage)) {
    return { code: 'LLM_AUTH', error: ERROR_MESSAGES.LLM_AUTH };
  }

  if (/\b(?:429|rate[_\s]limit(?:ed)?|too\s+many\s+requests)\b/i.test(rawMessage)) {
    return { code: 'LLM_RATE_LIMITED', error: ERROR_MESSAGES.LLM_RATE_LIMITED };
  }

  return {
    code: 'LLM_STREAM_ERROR',
    error: ERROR_MESSAGES.LLM_STREAM_ERROR
  };
}

/**
 * Filtre à état streaming pour éliminer les balises <think>...</think> et leur contenu.
 * Gère les balises coupées entre plusieurs chunks.
 * Garde en mémoire tampon une queue maximale de 7 caractères (strict nécessaire).
 */
export function createThinkFilter() {
  let inThink = false;
  let tail = '';
  let hasProducedVisibleText = false;

  const OPEN_TAG = '<think>';
  const CLOSE_TAG = '</think>';

  return {
    /**
     * Traite un morceau de texte reçu et renvoie la portion visible à émettre.
     */
    process(chunk: string): string {
      let buffer = tail + chunk;
      tail = '';
      let visible = '';

      while (buffer.length > 0) {
        if (!inThink) {
          const openIndex = buffer.indexOf(OPEN_TAG);
          if (openIndex === -1) {
            // Vérifier si la fin du buffer correspond à un préfixe de OPEN_TAG
            let partialLen = 0;
            for (let len = Math.min(buffer.length, OPEN_TAG.length - 1); len > 0; len--) {
              if (OPEN_TAG.startsWith(buffer.slice(-len))) {
                partialLen = len;
                break;
              }
            }
            if (partialLen > 0) {
              visible += buffer.slice(0, -partialLen);
              tail = buffer.slice(-partialLen);
              buffer = '';
            } else {
              visible += buffer;
              buffer = '';
            }
          } else {
            // Contenu avant la balise ouvrante
            visible += buffer.slice(0, openIndex);
            buffer = buffer.slice(openIndex + OPEN_TAG.length);
            inThink = true;
          }
        } else {
          const closeIndex = buffer.indexOf(CLOSE_TAG);
          if (closeIndex === -1) {
            // Vérifier si la fin correspond à un préfixe de CLOSE_TAG
            let partialLen = 0;
            for (let len = Math.min(buffer.length, CLOSE_TAG.length - 1); len > 0; len--) {
              if (CLOSE_TAG.startsWith(buffer.slice(-len))) {
                partialLen = len;
                break;
              }
            }
            if (partialLen > 0) {
              tail = buffer.slice(-partialLen);
            }
            buffer = '';
          } else {
            // Fin de la balise think
            buffer = buffer.slice(closeIndex + CLOSE_TAG.length);
            inThink = false;
          }
        }
      }

      if (visible.length > 0) {
        hasProducedVisibleText = true;
      }
      return visible;
    },

    /**
     * Finalise le flux. Si tail n'était pas une balise valide hors think, on la libère.
     */
    flush(): string {
      let remaining = '';
      if (!inThink && tail.length > 0) {
        remaining = tail;
        hasProducedVisibleText = true;
      }
      tail = '';
      return remaining;
    },

    /**
     * Indique si au moins un caractère visible a été produit.
     */
    hasVisibleText(): boolean {
      return hasProducedVisibleText;
    }
  };
}

/**
 * Surveille un générateur asynchrone avec un délai de premier token et un délai d'inactivité (idle).
 */
export async function* withIdleTimeout(
  source: AsyncIterable<LLMStreamChunk>,
  options: {
    firstTokenTimeoutMs?: number;
    idleTimeoutMs?: number;
    abortController?: AbortController;
  } = {}
): AsyncGenerator<LLMStreamChunk, void, unknown> {
  const firstTimeoutMs = options.firstTokenTimeoutMs ?? config.LLM_FIRST_TOKEN_TIMEOUT_MS;
  const idleTimeoutMs = options.idleTimeoutMs ?? config.LLM_IDLE_TIMEOUT_MS;
  const controller = options.abortController;

  const iterator = source[Symbol.asyncIterator]();
  let firstReceived = false;

  while (true) {
    const currentTimeout = firstReceived ? idleTimeoutMs : firstTimeoutMs;
    let timerId: ReturnType<typeof setTimeout> | undefined;

    const timeoutPromise = new Promise<{ isTimeout: true }>((resolve) => {
      timerId = setTimeout(() => resolve({ isTimeout: true }), currentTimeout);
    });

    try {
      const nextPromise = iterator.next().then((res) => ({ isTimeout: false as const, res }));
      const raced = await Promise.race([nextPromise, timeoutPromise]);

      if (raced.isTimeout) {
        if (controller) {
          controller.abort();
        }
        yield {
          type: 'error',
          code: 'LLM_TIMEOUT',
          error: ERROR_MESSAGES.LLM_TIMEOUT
        };
        return;
      }

      const { res } = raced;
      if (res.done) {
        return;
      }

      firstReceived = true;
      yield res.value;
    } finally {
      if (timerId !== undefined) {
        clearTimeout(timerId);
      }
    }
  }
}
