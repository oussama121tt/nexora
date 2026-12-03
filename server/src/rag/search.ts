// RAG.1 — recherche de passages, FILTRÉE par les matières autorisées AVANT tout classement :
//   - texte : SQL « where subject_id = any(autorisées) » puis classement ts_rank_cd ;
//   - vecteurs : seuls les vecteurs des matières autorisées sont chargés et comparés (produit scalaire, vecteurs
//     normalisés) ; un vecteur d'un autre modèle n'est jamais comparé.
// Fusion des deux classements par rangs (RRF), sans mélanger leurs scores : un score texte et une similarité
// vectorielle ne sont pas comparables, chacun a son propre seuil (RagThresholds), calibré par rag:eval.
// Mode dégradé : sans embeddings (Ollama arrêté, vecteurs non calculés), la recherche texte seule continue.
import type { Sql } from '../db/pool.js';
import type { Embedder } from './embed.js';

/** Seuils provisoires du serveur quand server/.env n'en fixe pas (prudents ; à remplacer par la calibration). */
export const PROVISIONAL_THRESHOLDS = { dense: 0.55, lexical: 0.6 } as const;

export interface RagThresholds {
  /** Similarité cosinus minimale (bge-m3) pour qu'un passage soit jugé pertinent. */
  dense: number;
  /** Score texte minimal (ts_rank_cd normalisé, entre 0 et 1). */
  lexical: number;
  /** false tant que les valeurs n'ont pas été fixées par rag:eval sur des questions validées. */
  calibrated: boolean;
}

export interface Hit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  subjectId: string;
  subjectName: string;
  refLabel: string;
  heading: string | null;
  content: string;
  /** RAG.3 — texte lu par OCR (page scannée) : à présenter comme tel. */
  ocr?: boolean;
  /** Score texte (null si le passage n'est pas trouvé par la recherche texte). */
  lexical: number | null;
  /** Similarité cosinus (null sans embeddings). */
  dense: number | null;
  /** Fusion des rangs (sert uniquement à l'ordre). */
  fused: number;
  /** Au-dessus du seuil de son propre score (texte ou vecteur). */
  relevant: boolean;
}

export interface SearchResult {
  mode: 'hybrid' | 'lexical';
  /** Raison du mode texte seul (Ollama injoignable, vecteurs absents…). */
  degraded: string | null;
  hits: Hit[];
  /** Au moins un passage pertinent : sinon le tuteur doit dire qu'il n'a rien trouvé dans les cours. */
  answerable: boolean;
  timings: { lexicalMs: number; embedMs: number; denseMs: number; totalMs: number };
}

interface SubjectVectors { stamp: string; ids: string[]; owners: Array<string | null>; dims: number; data: Float32Array }

const RRF_K = 60;

export class RagSearch {
  private readonly cache = new Map<string, SubjectVectors>();

  constructor(private readonly sql: Sql, private readonly embedder: Embedder | null, private readonly thresholds: RagThresholds) {}

  get settings(): RagThresholds { return this.thresholds; }

  /**
   * PERF.2 — vecteurs de PLUSIEURS matières : une seule requête d'empreintes pour toutes (au lieu d'une par matière),
   * puis une seule lecture pour celles dont les passages ont changé. Même règle qu'avant : une matière est relue
   * seulement si son empreinte (dernière mise à jour + nombre de passages de ce modèle) a changé ; une matière sans
   * passage de ce modèle sort du cache. Les matières sont rendues dans l'ordre demandé.
   */
  private async vectorsFor(subjectIds: string[], model: string): Promise<SubjectVectors[]> {
    const stamps = await this.sql<Array<{ subject_id: string; stamp: string }>>`
      select c.subject_id::text, coalesce(max(d.updated_at)::text, '') || ':' || count(c.id)::text as stamp
      from rag_chunks c join rag_documents d on d.id = c.document_id
      where c.subject_id = any(${subjectIds}::uuid[]) and c.embed_model = ${model}
      group by c.subject_id`;
    const stampOf = new Map(stamps.map((s) => [s.subject_id, `${model}:${s.stamp}`]));
    for (const sid of subjectIds) if (!stampOf.has(sid)) this.cache.delete(sid);
    const stale = subjectIds.filter((sid) => stampOf.has(sid) && this.cache.get(sid)?.stamp !== stampOf.get(sid));
    if (stale.length) {
      const rows = await this.sql<Array<{ subject_id: string; id: string; embedding: number[]; owner_user_id: string | null }>>`
        select subject_id::text, id::text, embedding, owner_user_id from rag_chunks
        where subject_id = any(${stale}::uuid[]) and embed_model = ${model}`;
      const bySubject = new Map<string, Array<(typeof rows)[number]>>();
      for (const r of rows) {
        const list = bySubject.get(r.subject_id);
        if (list) list.push(r);
        else bySubject.set(r.subject_id, [r]);
      }
      for (const sid of stale) {
        const list = bySubject.get(sid);
        // Passages supprimés entre les deux requêtes : la matière sera relue à la prochaine recherche.
        if (!list?.length) { this.cache.delete(sid); continue; }
        const dims = list[0].embedding.length;
        const data = new Float32Array(list.length * dims);
        list.forEach((r, i) => data.set(r.embedding, i * dims));
        this.cache.set(sid, { stamp: stampOf.get(sid)!, ids: list.map((r) => r.id), owners: list.map((r) => r.owner_user_id), dims, data });
      }
    }
    return subjectIds.flatMap((sid) => {
      const v = stampOf.has(sid) ? this.cache.get(sid) : undefined;
      return v ? [v] : [];
    });
  }

  /**
   * viewerId : compte qui cherche. Les passages PRIVÉS (documents déposés par un étudiant) ne sont visibles que de leur
   * propriétaire ; sans viewerId, seuls les passages des matières le sont. Filtre appliqué avant le classement.
   * onlyDocumentId : restreint la recherche à un document (génération d'un test d'entraînement).
   */
  async search(query: string, subjectIds: string[], k = 5, candidates = 30, opts: { viewerId?: string | null; onlyDocumentId?: string } = {}): Promise<SearchResult> {
    const viewer = opts.viewerId ?? null;
    const onlyDoc = opts.onlyDocumentId ?? null;
    const t0 = performance.now();
    const empty = (degraded: string | null): SearchResult => ({ mode: 'lexical', degraded, hits: [], answerable: false, timings: { lexicalMs: 0, embedMs: 0, denseMs: 0, totalMs: performance.now() - t0 } });
    const q = query.trim().slice(0, 1000);
    if (!q || !subjectIds.length) return empty(null);

    // 1. Texte : filtre des matières dans la requête même (avant le classement).
    const tl = performance.now();
    const lexRows = await this.sql<Array<{ id: string; r: number }>>`
      select c.id::text, ts_rank_cd(c.tsv, query, 32) as r
      from rag_chunks c,
           -- Termes de la question reliés par OU (une question en langue naturelle ne contient pas tous ses mots
           -- dans un même passage) ; le classement favorise les passages qui en contiennent le plus.
           to_tsquery('french', replace(plainto_tsquery('french', ${q})::text, ' & ', ' | ')) query
      where c.subject_id = any(${subjectIds}::uuid[]) and c.tsv @@ query
        and (c.owner_user_id is null or c.owner_user_id = ${viewer}::text)
        and (${onlyDoc}::uuid is null or c.document_id = ${onlyDoc}::uuid)
      order by r desc limit ${candidates}`;
    const lexicalMs = performance.now() - tl;

    // 2. Vecteurs, si disponibles.
    let degraded: string | null = null;
    let embedMs = 0;
    let denseMs = 0;
    const dense: Array<{ id: string; s: number }> = [];
    if (!this.embedder) degraded = 'embeddings non configurés';
    else {
      try {
        const te = performance.now();
        const [qv] = await this.embedder.embed([q]);
        embedMs = performance.now() - te;
        const td = performance.now();
        const all = await this.vectorsFor(subjectIds, this.embedder.model);
        const any = all.length > 0;
        const allowed = onlyDoc && any ? new Set((await this.sql<{ id: string }[]>`select id::text from rag_chunks where document_id = ${onlyDoc}`).map((r) => r.id)) : null;
        for (const v of all) {
          if (v.dims !== qv.length) continue;
          for (let i = 0; i < v.ids.length; i += 1) {
            if (v.owners[i] !== null && v.owners[i] !== viewer) continue; // passage privé d'un autre compte
            if (allowed && !allowed.has(v.ids[i])) continue;
            let s = 0;
            const off = i * v.dims;
            for (let j = 0; j < v.dims; j += 1) s += v.data[off + j] * qv[j];
            dense.push({ id: v.ids[i], s });
          }
        }
        dense.sort((a, b) => b.s - a.s);
        dense.splice(candidates);
        denseMs = performance.now() - td;
        if (!any) degraded = 'aucun vecteur calculé pour ces matières (rag:ingest sans --no-embed)';
      } catch (e) {
        degraded = `embeddings indisponibles : ${(e as Error).message.slice(0, 160)}`;
      }
    }

    // 3. Fusion par rangs (RRF) ; chaque score garde son propre seuil.
    const fused = new Map<string, { lexical: number | null; dense: number | null; f: number }>();
    lexRows.forEach((r, i) => fused.set(r.id, { lexical: r.r, dense: null, f: 1 / (RRF_K + i + 1) }));
    dense.forEach((d, i) => {
      const e = fused.get(d.id) ?? { lexical: null, dense: null, f: 0 };
      e.dense = d.s;
      e.f += 1 / (RRF_K + i + 1);
      fused.set(d.id, e);
    });
    const top = [...fused].sort((a, b) => b[1].f - a[1].f).slice(0, k);
    if (!top.length) return { ...empty(degraded), mode: degraded ? 'lexical' : 'hybrid', timings: { lexicalMs, embedMs, denseMs, totalMs: performance.now() - t0 } };
    const details = await this.sql<Array<{ id: string; document_id: string; title: string; subject_id: string; subject_name: string; ref_label: string; heading: string | null; content: string; ocr: boolean }>>`
      select c.id::text, c.document_id::text, d.title, c.subject_id::text, s.name as subject_name, c.ref_label, c.heading, c.content, c.ocr
      from rag_chunks c join rag_documents d on d.id = c.document_id join subjects s on s.id = c.subject_id
      where c.id = any(${top.map(([id]) => id)}::uuid[]) and c.subject_id = any(${subjectIds}::uuid[])`;
    const byId = new Map(details.map((d) => [d.id, d]));
    const th = this.thresholds;
    const hits: Hit[] = top.flatMap(([id, e]) => {
      const d = byId.get(id);
      if (!d) return [];
      // Décision de pertinence : en mode hybride, la similarité vectorielle SEULE (la calibration a montré que le score
      // texte sépare mal les questions sans réponse) ; en mode dégradé (pas de vecteurs), le score texte et son seuil.
      const relevant = degraded ? (e.lexical !== null && e.lexical >= th.lexical) : (e.dense !== null && e.dense >= th.dense);
      return [{
        chunkId: id, documentId: d.document_id, documentTitle: d.title, subjectId: d.subject_id, subjectName: d.subject_name,
        refLabel: d.ref_label, heading: d.heading, content: d.content, ...(d.ocr ? { ocr: true } : {}), lexical: e.lexical, dense: e.dense, fused: e.f, relevant,
      }];
    });
    return {
      mode: degraded ? 'lexical' : 'hybrid', degraded, hits, answerable: hits.some((h) => h.relevant),
      timings: { lexicalMs, embedMs, denseMs, totalMs: performance.now() - t0 },
    };
  }
}
