// AGENTS — agent de personnalisation : ressource du cours à relire pour une compétence recommandée.
// Recherche PAR MOTS (plein texte Postgres, français) du nom de la compétence dans les cours indexés de la matière :
// rapide, sans LLM ni vecteurs. Rien n'est inventé : sans passage correspondant, pas de ressource.
import type { Sql } from '../db/pool.js';

export interface Resource { document: string; ref: string; heading: string | null; subject: string }

export async function resourceFor(sql: Sql, subjectId: string, competencyName: string): Promise<Resource | null> {
  const [r] = await sql<Array<{ title: string; ref_label: string; heading: string | null; subject: string; rank: number }>>`
    select d.title, c.ref_label, c.heading, s.name as subject, ts_rank(c.tsv, q) as rank
    from rag_chunks c
    join rag_documents d on d.id = c.document_id
    join subjects s on s.id = c.subject_id,
         plainto_tsquery('french', ${competencyName}) q
    where c.subject_id = ${subjectId} and c.tsv @@ q and c.owner_user_id is null -- jamais le document privé d'un étudiant
    order by rank desc, d.title, c.ordinal
    limit 1`;
  return r ? { document: r.title, ref: r.ref_label, heading: r.heading, subject: r.subject } : null;
}
