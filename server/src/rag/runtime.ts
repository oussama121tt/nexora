// RAG.1 — instance partagée de la recherche (serveur). Sans base : pas de RAG.
import { config } from '../config.js';
import { db } from '../kt/runtime.js';
import { OllamaEmbedder } from './embed.js';
import { PROVISIONAL_THRESHOLDS, RagSearch, type RagThresholds } from './search.js';

/**
 * Seuils : ceux de server/.env s'ils sont fixés (valeurs issues de rag:eval), sinon PROVISOIRES, marqués
 * calibrated: false. Les valeurs provisoires sont volontairement prudentes (peu de faux positifs) ; elles ne sont pas
 * une mesure et doivent être remplacées par la calibration.
 */
export const ragThresholds: RagThresholds = {
  dense: config.RAG_THRESHOLD_DENSE ?? PROVISIONAL_THRESHOLDS.dense,
  lexical: config.RAG_THRESHOLD_LEXICAL ?? PROVISIONAL_THRESHOLDS.lexical,
  calibrated: config.RAG_THRESHOLD_DENSE !== undefined && config.RAG_THRESHOLD_LEXICAL !== undefined,
};

export const ragSearch: RagSearch | null = db && config.RAG_ENABLED === '1'
  ? new RagSearch(db, new OllamaEmbedder(config.RAG_EMBED_URL, config.RAG_EMBED_MODEL, config.RAG_EMBED_TIMEOUT_MS, config.RAG_EMBED_KEEP_ALIVE), ragThresholds)
  : null;
