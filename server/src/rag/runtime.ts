// RAG.1 — instance partagée de la recherche (serveur). Sans base : pas de RAG.
import { homedir } from 'node:os';
import { join } from 'node:path';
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

/** PERF.2 — dossier du cache disque des vecteurs : hors du dépôt (dossier local de l'utilisateur), « off » = aucun. */
export function vectorCacheDir(value: string | undefined, env: NodeJS.ProcessEnv = process.env): string | null {
  if (value?.toLowerCase() === 'off') return null;
  if (value) return value;
  return join(env.LOCALAPPDATA || join(homedir(), '.cache'), 'nexora', 'rag-vecteurs');
}

export const ragSearch: RagSearch | null = db && config.RAG_ENABLED === '1'
  ? new RagSearch(db, new OllamaEmbedder(config.RAG_EMBED_URL, config.RAG_EMBED_MODEL, config.RAG_EMBED_TIMEOUT_MS, config.RAG_EMBED_KEEP_ALIVE), ragThresholds, {
    cacheDir: vectorCacheDir(config.RAG_VECTOR_CACHE_DIR),
    log: (msg, extra) => console.warn(`rag : ${msg}`, extra ?? {}),
  })
  : null;
