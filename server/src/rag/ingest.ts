// RAG.1 — indexation des cours d'une matière, reprenable et sans doublons :
//   - un fichier est identifié par (matière, chemin relatif) ; son empreinte SHA-256 dit s'il a changé ;
//   - inchangé (même empreinte, même configuration de découpage) : rien n'est recalculé ;
//   - modifié : ses anciens passages sont supprimés et remplacés, dans une transaction ;
//   - disparu du dossier : le document et ses passages sont supprimés ;
//   - embeddings : seuls les passages sans vecteur (ou d'un autre modèle) sont calculés, par lots ; une interruption
//     reprend au lot suivant au prochain lancement.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, relative, sep } from 'node:path';
import type { Exec, Sql } from '../db/pool.js';
import { REAL_ARRAY_OID } from '../db/pool.js';
import { CODE_LANGS, extractFile, kindOf, type DocKind, type Unit } from './extract.js';
import { CHUNKER_VERSION, chunkUnit } from './chunk.js';
import type { OcrEngine } from './ocr.js';
import { embedInput, type Embedder } from './embed.js';

export type Action = 'new' | 'updated' | 'unchanged' | 'deleted' | 'skipped';

export interface DocReport {
  path: string;
  action: Action;
  status: 'indexed' | 'partial' | 'ignored' | 'unsupported' | 'error';
  reason: string | null;
  units: number;
  empty: string[];
  garbled: string[];
  chunks: number;
  /** RAG.3 — pages soumises à l'OCR (gardées ou écartées, avec la confiance). */
  ocr?: Array<{ label: string; confidence: number | null; kept: boolean; reason?: string }>;
}

/** RAG.3 — version enregistrée d'un document indexé AVEC l'OCR demandée. */
export const OCR_VERSION_SUFFIX = '+ocr';

/**
 * Le document est-il à jour ? Avec l'OCR demandée, un document qui a des pages vides ou mal extraites et n'a pas
 * encore été lu par OCR est recalculé. Sans l'OCR demandée, un document déjà lu par OCR est gardé tel quel
 * (il ne perd pas ses pages OCR).
 */
export function upToDate(prev: { chunker_version: string; issues: Array<{ quality: string }> }, ocr: boolean): boolean {
  if (prev.chunker_version === CHUNKER_VERSION + OCR_VERSION_SUFFIX) return true;
  if (prev.chunker_version !== CHUNKER_VERSION) return false;
  return !ocr || prev.issues.length === 0;
}

export interface SubjectReport {
  subject: string;
  documents: DocReport[];
  embedded: number;
  embedPending: number;
  embedError: string | null;
  seconds: number;
}

const walk = (dir: string): string[] =>
  readdirSync(dir).sort().flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const UNSUPPORTED_REASON = (ext: string) =>
  CODE_LANGS[ext]
    ? 'fichier de code : non indexé sans l’option --code'
    : ['.png', '.jpg', '.jpeg', '.gif'].includes(ext) ? 'image seule : non indexée' : `type ${ext || '(sans extension)'} non pris en charge`;

function statusOf(units: Unit[], chunks: number): { status: 'indexed' | 'partial' | 'ignored'; reason: string | null } {
  if (!units.length) return { status: 'ignored', reason: 'document sans page, diapositive ni section' };
  if (!chunks) {
    const allEmpty = units.every((u) => u.quality === 'empty');
    return { status: 'ignored', reason: allEmpty ? 'aucun texte extractible (scan ou images ; pas d’OCR)' : 'texte illisible (extraction mal encodée)' };
  }
  return units.some((u) => u.quality !== 'ok') ? { status: 'partial', reason: 'certaines unités sont vides ou mal extraites' } : { status: 'indexed', reason: null };
}

/** RAG.2 — provenance d'un document : dossier indexé par rag:ingest, ou dépôt d'un enseignant sur le site. */
export interface DocOrigin {
  origin: 'folder' | 'upload' | 'student'; uploadedBy: string | null; storedPath: string | null;
  /** ENTRAÎNEMENT — document privé d'un étudiant (origin « student ») : propriétaire, seul à le voir. */
  ownerUserId?: string | null;
}
const FOLDER: DocOrigin = { origin: 'folder', uploadedBy: null, storedPath: null };

async function replaceDocument(tx: Exec, subjectId: string, rel: string, kind: DocKind, sha: string, size: number, units: Unit[], from: DocOrigin = FOLDER, ocrUsed = false): Promise<{ id: string; chunks: number; status: DocReport['status']; reason: string | null }> {
  const version = ocrUsed ? CHUNKER_VERSION + OCR_VERSION_SUFFIX : CHUNKER_VERSION;
  const ocrUnits = units.filter((u) => u.ocr).map((u) => ({ ref: u.label, confidence: u.ocr!.confidence }));
  const passages = units.flatMap((u) => chunkUnit(u).map((p) => ({ u, p })));
  const st = statusOf(units, passages.length);
  const issues = units.filter((u) => u.quality !== 'ok').map((u) => ({ ref: u.label, quality: u.quality }));
  const [doc] = await tx<{ id: string }[]>`
    insert into rag_documents (subject_id, source_path, title, kind, sha256, size_bytes, status, ignore_reason,
                               units_total, units_empty, units_garbled, issues, chunker_version, embed_model,
                               origin, uploaded_by, stored_path, ocr_units, owner_user_id)
    values (${subjectId}, ${rel}, ${basename(rel, extname(rel))}, ${kind}, ${sha}, ${size}, ${st.status}, ${st.reason},
            ${units.length}, ${units.filter((u) => u.quality === 'empty').length}, ${units.filter((u) => u.quality === 'garbled').length},
            ${tx.json(issues)}, ${version}, null, ${from.origin}, ${from.uploadedBy}, ${from.storedPath}, ${tx.json(ocrUnits)}, ${from.ownerUserId ?? null})
    on conflict (subject_id, source_path) do update set
      title = excluded.title, kind = excluded.kind, sha256 = excluded.sha256, size_bytes = excluded.size_bytes,
      status = excluded.status, ignore_reason = excluded.ignore_reason, units_total = excluded.units_total,
      units_empty = excluded.units_empty, units_garbled = excluded.units_garbled, issues = excluded.issues,
      chunker_version = excluded.chunker_version, embed_model = null, origin = excluded.origin,
      uploaded_by = excluded.uploaded_by, stored_path = excluded.stored_path, ocr_units = excluded.ocr_units,
      owner_user_id = excluded.owner_user_id, updated_at = now()
    returning id`;
  await tx`delete from rag_chunks where document_id = ${doc.id}`;
  let ordinal = 0;
  for (const { u, p } of passages) {
    ordinal += 1;
    await tx`
      insert into rag_chunks (document_id, subject_id, ordinal, ref_kind, ref_index, ref_label, heading, content, ocr, owner_user_id)
      values (${doc.id}, ${subjectId}, ${ordinal}, ${u.ref}, ${u.index}, ${u.label}, ${p.heading}, ${p.text.slice(0, 4000)}, ${Boolean(u.ocr)}, ${from.ownerUserId ?? null})`;
  }
  return { id: doc.id, chunks: passages.length, status: st.status, reason: st.reason };
}

/** Calcule les vecteurs manquants d'une matière, par lots. Renvoie le nombre calculé et le reste. */
export async function embedPending(sql: Sql, subjectId: string, embedder: Embedder, batch = 16, onBatch?: (done: number, total: number) => void): Promise<{ embedded: number; pending: number }> {
  const [{ n }] = await sql<{ n: number }[]>`
    select count(*)::int as n from rag_chunks where subject_id = ${subjectId} and embed_model is distinct from ${embedder.model}`;
  let done = 0;
  for (;;) {
    const rows = await sql<Array<{ id: string; heading: string | null; content: string }>>`
      select id, heading, content from rag_chunks
      where subject_id = ${subjectId} and embed_model is distinct from ${embedder.model}
      order by document_id, ordinal limit ${batch}`;
    if (!rows.length) break;
    const vectors = await embedder.embed(rows.map((r) => embedInput(r.heading, r.content)));
    await sql.begin(async (tx) => {
      for (let i = 0; i < rows.length; i += 1) {
        await tx`update rag_chunks set embedding = ${tx.array(vectors[i], REAL_ARRAY_OID)}, embed_model = ${embedder.model} where id = ${rows[i].id}`;
      }
    });
    done += rows.length;
    onBatch?.(done, n);
  }
  // Un document est marqué du modèle quand tous ses passages ont un vecteur de ce modèle.
  await sql`
    update rag_documents d set embed_model = ${embedder.model}
    where d.subject_id = ${subjectId}
      and exists (select 1 from rag_chunks c where c.document_id = d.id)
      and not exists (select 1 from rag_chunks c where c.document_id = d.id and c.embed_model is distinct from ${embedder.model})`;
  return { embedded: done, pending: n - done };
}

export async function ingestSubject(sql: Sql, opts: {
  subjectId: string; subjectName: string; root: string; embedder: Embedder | null;
  log?: (msg: string) => void; dryRun?: boolean;
  /** RAG.3 — indexer aussi les fichiers de code du dossier (.py, .sql, .java…). */
  code?: boolean;
  /** RAG.3 — OCR des pages de PDF sans texte. */
  ocr?: OcrEngine;
}): Promise<SubjectReport> {
  const t0 = Date.now();
  const log = opts.log ?? (() => undefined);
  const files = walk(opts.root);
  const report: DocReport[] = [];
  const seen = new Set<string>();
  const existing = new Map((await sql<Array<{ source_path: string; sha256: string; chunker_version: string; status: string; ignore_reason: string | null; units_total: number; issues: Array<{ ref: string; quality: string }> }>>`
    select source_path, sha256, chunker_version, status, ignore_reason, units_total, issues from rag_documents
    where subject_id = ${opts.subjectId} and origin = 'folder'`).map((r) => [r.source_path, r]));

  for (const file of files) {
    // Forme Unicode NFC : un même nom (é composé ou décomposé selon le système) donne une seule clé.
    const rel = relative(opts.root, file).split(sep).join('/').normalize('NFC');
    const ext = extname(file).toLowerCase();
    const kind = kindOf(ext, { code: opts.code ?? false });
    if (!kind) {
      // Sans --code, un fichier de code déjà indexé n'est pas supprimé pour autant (il reste « vu »).
      if (CODE_LANGS[ext]) seen.add(rel);
      report.push({ path: rel, action: 'skipped', status: 'unsupported', reason: UNSUPPORTED_REASON(ext), units: 0, empty: [], garbled: [], chunks: 0 });
      continue;
    }
    seen.add(rel);
    const data = readFileSync(file);
    const sha = createHash('sha256').update(data).digest('hex');
    const prev = existing.get(rel);
    if (prev && prev.sha256 === sha && upToDate(prev, Boolean(opts.ocr) && kind === 'pdf')) {
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_chunks c join rag_documents d on d.id = c.document_id where d.subject_id = ${opts.subjectId} and d.source_path = ${rel}`;
      report.push({
        path: rel, action: 'unchanged', status: prev.status as DocReport['status'], reason: prev.ignore_reason, units: prev.units_total,
        empty: prev.issues.filter((i) => i.quality === 'empty').map((i) => i.ref), garbled: prev.issues.filter((i) => i.quality === 'garbled').map((i) => i.ref), chunks: n,
      });
      continue;
    }
    try {
      const ex = await extractFile(file, kind, { ocr: kind === 'pdf' ? opts.ocr : undefined });
      const empty = ex.units.filter((u) => u.quality === 'empty').map((u) => u.label);
      const garbled = ex.units.filter((u) => u.quality === 'garbled').map((u) => u.label);
      if (opts.dryRun) {
        const chunks = ex.units.reduce((s, u) => s + chunkUnit(u).length, 0);
        const st = statusOf(ex.units, chunks);
        report.push({ path: rel, action: prev ? 'updated' : 'new', status: st.status, reason: st.reason, units: ex.units.length, empty, garbled, chunks, ...(ex.ocr ? { ocr: ex.ocr } : {}) });
        continue;
      }
      const r = await sql.begin((tx) => replaceDocument(tx, opts.subjectId, rel, kind, sha, data.length, ex.units, FOLDER, Boolean(ex.ocr)));
      report.push({ path: rel, action: prev ? 'updated' : 'new', status: r.status, reason: r.reason, units: ex.units.length, empty, garbled, chunks: r.chunks, ...(ex.ocr ? { ocr: ex.ocr } : {}) });
      log(`${prev ? 'mis à jour' : 'nouveau'} : ${rel} (${r.chunks} passages, ${r.status})`);
    } catch (e) {
      report.push({ path: rel, action: 'skipped', status: 'error', reason: `extraction impossible : ${(e as Error).message.slice(0, 200)}`, units: 0, empty: [], garbled: [], chunks: 0 });
    }
  }

  // Fichiers disparus du dossier : document et passages supprimés.
  for (const rel of existing.keys()) {
    if (seen.has(rel)) continue;
    // Seuls les documents du dossier (origin = folder) : un cours déposé sur le site n'est jamais supprimé ici.
    if (!opts.dryRun) await sql`delete from rag_documents where subject_id = ${opts.subjectId} and source_path = ${rel} and origin = 'folder'`;
    report.push({ path: rel, action: 'deleted', status: 'ignored', reason: 'fichier absent du dossier', units: 0, empty: [], garbled: [], chunks: 0 });
    log(`supprimé : ${rel}`);
  }

  let embedded = 0;
  let embedPendingCount = 0;
  let embedError: string | null = null;
  if (opts.embedder && !opts.dryRun) {
    try {
      const r = await embedPending(sql, opts.subjectId, opts.embedder, 16, (d, t) => log(`embeddings ${d}/${t}`));
      embedded = r.embedded;
      embedPendingCount = r.pending;
    } catch (e) {
      embedError = (e as Error).message;
    }
  }
  if (!opts.dryRun) {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_chunks where subject_id = ${opts.subjectId} and embedding is null`;
    embedPendingCount = n;
  }
  return { subject: opts.subjectName, documents: report, embedded, embedPending: embedPendingCount, embedError, seconds: (Date.now() - t0) / 1000 };
}

/**
 * RAG.2 — indexe UN fichier (cours déposé sur le site). Même règles que le dossier : empreinte inchangée et même
 * découpage = rien n'est recalculé ; sinon les passages sont remplacés dans une transaction. Les vecteurs sont
 * calculés ensuite (embedPending), hors de cette fonction.
 */
export async function ingestOneFile(sql: Sql, opts: { subjectId: string; rel: string; file: string; from: DocOrigin; ocr?: OcrEngine }): Promise<DocReport & { documentId: string | null }> {
  const ext = extname(opts.file).toLowerCase();
  // Dépôt enseignant : les fichiers de code sont toujours acceptés.
  const kind = kindOf(ext, { code: true });
  if (!kind) return { path: opts.rel, action: 'skipped', status: 'unsupported', reason: UNSUPPORTED_REASON(ext), units: 0, empty: [], garbled: [], chunks: 0, documentId: null };
  const data = readFileSync(opts.file);
  const sha = createHash('sha256').update(data).digest('hex');
  const [prev] = await sql<Array<{ id: string; sha256: string; chunker_version: string; status: string; ignore_reason: string | null; units_total: number; issues: Array<{ ref: string; quality: string }> }>>`
    select id, sha256, chunker_version, status, ignore_reason, units_total, issues from rag_documents
    where subject_id = ${opts.subjectId} and source_path = ${opts.rel}`;
  if (prev && prev.sha256 === sha && upToDate(prev, Boolean(opts.ocr) && kind === 'pdf')) {
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_chunks where document_id = ${prev.id}`;
    return {
      path: opts.rel, action: 'unchanged', status: prev.status as DocReport['status'], reason: prev.ignore_reason, units: prev.units_total,
      empty: prev.issues.filter((i) => i.quality === 'empty').map((i) => i.ref), garbled: prev.issues.filter((i) => i.quality === 'garbled').map((i) => i.ref),
      chunks: n, documentId: prev.id,
    };
  }
  try {
    const ex = await extractFile(opts.file, kind, { ocr: kind === 'pdf' ? opts.ocr : undefined });
    const r = await sql.begin((tx) => replaceDocument(tx, opts.subjectId, opts.rel, kind, sha, data.length, ex.units, opts.from, Boolean(ex.ocr)));
    return {
      path: opts.rel, action: prev ? 'updated' : 'new', status: r.status, reason: r.reason, units: ex.units.length,
      empty: ex.units.filter((u) => u.quality === 'empty').map((u) => u.label), garbled: ex.units.filter((u) => u.quality === 'garbled').map((u) => u.label),
      chunks: r.chunks, documentId: r.id, ...(ex.ocr ? { ocr: ex.ocr } : {}),
    };
  } catch (e) {
    return { path: opts.rel, action: 'skipped', status: 'error', reason: `extraction impossible : ${(e as Error).message.slice(0, 200)}`, units: 0, empty: [], garbled: [], chunks: 0, documentId: prev?.id ?? null };
  }
}
