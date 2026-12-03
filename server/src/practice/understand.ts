// ENTRAÎNEMENT — agent de compréhension (docs/ENTRAINEMENT.md) : avant de générer un test, il lit le document de
// l'étudiant et décide, par RÈGLES (aucun LLM) :
//   - le langage du document (Python ou non) → type des « exercices » : code exécuté (Python) ou réponse courte ;
//   - les passages utilisables comme source d'une question (assez de texte) ;
//   - les compétences de la matière que le document aborde (recherche plein texte du nom de chaque compétence).
// Rien n'est inventé : un document sans passage utilisable ne donne pas de test.
import type { Sql } from '../db/pool.js';

export interface SourcePassage { chunkId: string; ordinal: number; ref: string; heading: string | null; content: string; ocr: boolean }

export interface Understanding {
  documentId: string;
  title: string;
  subjectId: string;
  subjectName: string;
  python: boolean;
  passages: SourcePassage[];
  competencies: string[];
}

/** Passage assez riche pour en tirer une question (au moins 160 caractères de texte). */
export function usable(p: { content: string }): boolean {
  return p.content.replace(/\s+/g, ' ').trim().length >= 160;
}

/** Indices de Python : fichier .py, ou au moins 2 passages avec des lignes Python caractéristiques. */
export function looksPython(sourcePath: string, passages: Array<{ content: string }>): boolean {
  if (/\.py$/i.test(sourcePath)) return true;
  const pyLine = /(^|\n)\s*(def \w+\(.*\)\s*:|for \w+ in .+:|import \w+|print\(|elif .+:|while .+:\s*$)/m;
  return passages.filter((p) => pyLine.test(p.content)).length >= 2;
}

/** Document utilisable par CET étudiant : le sien (privé), ou un cours d'une matière où il est inscrit. */
export async function understandDocument(sql: Sql, documentId: string, ownerId: string): Promise<Understanding | null> {
  const [doc] = await sql<Array<{ id: string; title: string; source_path: string; subject_id: string; subject_name: string }>>`
    select d.id, d.title, d.source_path, d.subject_id, s.name as subject_name
    from rag_documents d join subjects s on s.id = d.subject_id
    where d.id = ${documentId}
      and (d.owner_user_id = ${ownerId}
           -- ou un cours de la matière (enseignant, dossier de cours) dans une matière active où l'étudiant est inscrit
           or (d.owner_user_id is null and s.archived_at is null
               and exists (select 1 from enrollments e where e.subject_id = d.subject_id and e.user_id = ${ownerId})))`;
  if (!doc) return null;
  const rows = await sql<Array<{ id: string; ordinal: number; ref_label: string; heading: string | null; content: string; ocr: boolean }>>`
    select id::text, ordinal, ref_label, heading, content, ocr from rag_chunks where document_id = ${documentId} order by ordinal`;
  const passages = rows.map((r) => ({ chunkId: r.id, ordinal: r.ordinal, ref: r.ref_label, heading: r.heading, content: r.content, ocr: r.ocr })).filter(usable);
  const comps = await sql<{ name: string }[]>`
    select c.name from competencies c
    where c.subject_id = ${doc.subject_id}
      and exists (select 1 from rag_chunks k where k.document_id = ${documentId} and k.tsv @@ plainto_tsquery('french', c.name))
    order by c.sort_order, c.name limit 12`;
  return {
    documentId: doc.id, title: doc.title, subjectId: doc.subject_id, subjectName: doc.subject_name,
    python: looksPython(doc.source_path, rows), passages, competencies: comps.map((c) => c.name),
  };
}

/**
 * Passages choisis pour `count` questions : d'abord ceux des questions ratées au test précédent (focus), puis des
 * passages répartis sur tout le document. Un passage peut revenir si le document est court (question différente).
 */
export function pickPassages(passages: SourcePassage[], count: number, focus: string[] = []): SourcePassage[] {
  if (!passages.length) return [];
  const byId = new Map(passages.map((p) => [p.chunkId, p]));
  const out: SourcePassage[] = [];
  for (const id of focus) { const p = byId.get(id); if (p && !out.includes(p) && out.length < count) out.push(p); }
  const rest = passages.filter((p) => !out.includes(p));
  const need = count - out.length;
  if (need > 0 && rest.length) {
    // Répartition régulière sur le document (début, milieu, fin), sans hasard : reproductible.
    const step = rest.length / Math.min(need, rest.length);
    for (let i = 0; i < Math.min(need, rest.length); i++) out.push(rest[Math.floor(i * step)]);
  }
  let k = 0;
  while (out.length < count) out.push(passages[k++ % passages.length]);
  return out;
}
