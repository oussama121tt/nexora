// RAG.1 — embeddings : bge-m3 servi par Ollama (local, gratuit). L'identifiant du modèle est enregistré avec chaque
// vecteur : changer de modèle impose de recalculer, et des vecteurs de modèles différents ne sont jamais comparés.
import { keepAliveField } from '../providers/llm/keepAlive.js';

export interface Embedder {
  /** Identifiant enregistré en base, par exemple « ollama:bge-m3 ». */
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}

/** Normalise un vecteur (norme 1) : la similarité cosinus devient un produit scalaire. */
export function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return n > 0 ? v.map((x) => x / n) : v;
}

export class EmbedderUnavailable extends Error {}

export class OllamaEmbedder implements Embedder {
  readonly model: string;
  /**
   * keepAlive (PERF.2) : durée de chargement envoyée à Ollama (RAG_EMBED_KEEP_ALIVE). Sans valeur, rien n'est envoyé :
   * OLLAMA_KEEP_ALIVE s'applique (avant PERF.2, « 2h » était imposé et écrasait ce réglage).
   */
  constructor(private readonly baseUrl = 'http://localhost:11434', private readonly name = 'bge-m3', private readonly timeoutMs = 120_000, private readonly keepAlive?: string) {
    this.model = `ollama:${name}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.name, input: texts, ...keepAliveField(this.baseUrl, this.keepAlive) }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (e) {
      throw new EmbedderUnavailable(`Ollama injoignable (${(e as Error).message})`);
    }
    if (!res.ok) throw new EmbedderUnavailable(`Ollama /api/embed → ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`);
    const body = (await res.json()) as { embeddings?: number[][] };
    if (!body.embeddings || body.embeddings.length !== texts.length) throw new EmbedderUnavailable('réponse d’embedding inattendue');
    return body.embeddings.map(normalize);
  }
}

/** Texte envoyé au modèle pour un passage : titre de section (contexte) puis contenu. */
export const embedInput = (heading: string | null, content: string) => (heading ? `${heading}\n${content}` : content);
