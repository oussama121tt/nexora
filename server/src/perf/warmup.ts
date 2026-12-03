// PERF.2 — préchauffage au démarrage du serveur, SANS bloquer l'écoute : la première question ne paie plus
// le chargement des modèles ni l'ouverture des connexions. Chaque étape est indépendante : une étape en échec est
// journalisée (code court) et n'empêche ni les autres ni le service.
//   1. connexions à la base (application et Better Auth) ouvertes ;
//   2. vecteurs des passages chargés en mémoire (toutes les matières indexées) ;
//   3. bge-m3 chargé par Ollama (un vecteur) ;
//   4. modèle du tuteur chargé, avec le prompt système (Ollama garde ce début de prompt en cache : la première
//      vraie question le réutilise). Seulement pour un LLM local (Ollama) : jamais d'appel payant à un service distant.

import type { Sql } from '../db/pool.js';
import { isLocalLlm, keepAliveField } from '../providers/llm/keepAlive.js';

export { isLocalLlm };

export interface WarmupDeps {
  db?: Sql | null;
  authPool?: { query(text: string): Promise<unknown> } | null;
  rag?: { preload(): Promise<{ subjects: number; vectors: number }>; warmEmbedder(): Promise<void> } | null;
  /** keepAlive : LLM_KEEP_ALIVE (même durée que les vraies questions). */
  llm?: { baseUrl: string; apiKey?: string; model: string; systemPrompt: string; keepAlive?: string } | null;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}

async function step(name: string, log: WarmupDeps['log'], work: () => Promise<Record<string, unknown> | void>): Promise<void> {
  const t = performance.now();
  try {
    const extra = await work();
    log('préchauffage', { step: name, ok: true, ms: Math.round(performance.now() - t), ...(extra ?? {}) });
  } catch (e) {
    log('préchauffage', { step: name, ok: false, ms: Math.round(performance.now() - t), code: (e as { code?: string }).code ?? (e as Error).name });
  }
}

/** Lance toutes les étapes en parallèle ; la promesse se résout quand toutes sont finies (ou en échec). */
export async function warmUp(d: WarmupDeps): Promise<void> {
  const db = d.db;
  const rag = d.rag;
  const llm = d.llm;
  await Promise.all([
    db ? step('base', d.log, async () => { await db`select 1`; }) : null,
    d.authPool ? step('base-auth', d.log, async () => { await d.authPool!.query('select 1'); }) : null,
    rag ? step('vecteurs', d.log, async () => rag.preload()) : null,
    rag ? step('bge-m3', d.log, async () => rag.warmEmbedder()) : null,
    llm && isLocalLlm(llm.baseUrl) ? step('llm', d.log, async () => {
      const r = await fetch(`${llm.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(llm.apiKey ? { Authorization: `Bearer ${llm.apiKey}` } : {}) },
        body: JSON.stringify({ model: llm.model, messages: [{ role: 'system', content: llm.systemPrompt }, { role: 'user', content: 'Bonjour' }], max_tokens: 1, stream: false, ...keepAliveField(llm.baseUrl, llm.keepAlive) }),
        signal: AbortSignal.timeout(180_000),
      });
      if (!r.ok) throw Object.assign(new Error('llm'), { code: `HTTP_${r.status}` });
      await r.text();
      return { model: llm.model };
    }) : null,
  ]);
}
