// VERIF.1 — cohérence des identifiants entre la base et le modèle simpleKT servi :
//   npm run kt:check
// Pour chaque compétence reliée au modèle (kt_skill_id) : l'identifiant existe-t-il dans le catalogue en base, dans le
// modèle réellement servi (GET /api/meta), et dans le parcours de la matière (subjects.kt_course_slug) ?
// Une compétence créée par un enseignant n'a pas de kt_skill_id : elle n'est jamais présentée comme prédite.
import 'dotenv/config';
import { openDb, closeDb } from '../db/pool.js';

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL absente');
  const catalog = process.env.KT_CATALOG || 'gi-v1';
  const ktUrl = (process.env.KT_URL || 'http://localhost:8765').replace(/\/+$/, '');
  const sql = openDb(url);
  try {
    const rows = await sql<Array<{ subject: string; code: string; kt_skill_id: string; slug: string | null; in_catalog: boolean; skill_slug: string | null }>>`
      select s.code as subject, c.code, c.kt_skill_id, s.kt_course_slug as slug,
             exists (select 1 from skills k where k.model_id = c.kt_skill_id and k.catalog_version = ${catalog}) as in_catalog,
             (select k.course_slug from skills k where k.model_id = c.kt_skill_id and k.catalog_version = ${catalog} limit 1) as skill_slug
      from competencies c join subjects s on s.id = c.subject_id
      where c.kt_skill_id is not null and c.archived_at is null`;
    const [{ free }] = await sql<{ free: number }[]>`select count(*)::int as free from competencies where kt_skill_id is null and archived_at is null`;
    let served: Set<string> | null = null;
    try {
      const meta = (await (await fetch(`${ktUrl}/api/meta`, { signal: AbortSignal.timeout(10_000) })).json()) as { skills: Array<{ id: string }> };
      served = new Set(meta.skills.map((s) => s.id));
    } catch (e) {
      console.warn(`⚠ service simpleKT injoignable (${ktUrl}) : vérification du modèle servi impossible (${(e as Error).message})`);
    }
    const problems: string[] = [];
    for (const r of rows) {
      if (!r.in_catalog) problems.push(`${r.subject}/${r.code} : ${r.kt_skill_id} absent du catalogue ${catalog} en base`);
      if (served && !served.has(r.kt_skill_id)) problems.push(`${r.subject}/${r.code} : ${r.kt_skill_id} inconnu du modèle simpleKT servi`);
      if (!r.slug) problems.push(`${r.subject}/${r.code} : matière sans parcours KT (kt_course_slug vide) mais compétence reliée au modèle`);
      else if (r.skill_slug && r.skill_slug !== r.slug) problems.push(`${r.subject}/${r.code} : ${r.kt_skill_id} appartient au parcours ${r.skill_slug}, pas à ${r.slug}`);
    }
    console.log(`Compétences reliées à simpleKT : ${rows.length} ; sans lien (statistiques de réussite seulement) : ${free}${served ? ` ; compétences du modèle servi : ${served.size}` : ''}`);
    if (problems.length) {
      console.log(`✗ ${problems.length} incohérence(s) :`);
      for (const p of problems) console.log(`  - ${p}`);
      process.exitCode = 1;
    } else if (served) console.log('✓ Tous les identifiants reliés existent dans le catalogue, dans le modèle servi et dans le parcours de leur matière.');
    else {
      console.log('✓ Catalogue et parcours cohérents. ✗ Modèle servi NON vérifié (simpleKT arrêté) : lancer « npm run kt » puis relancer cette commande.');
      process.exitCode = 1;
    }
  } finally {
    await closeDb(sql);
  }
}

main().catch((e: Error) => { console.error(`✗ ${e.message}`); process.exit(1); });
