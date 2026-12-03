// PH2.2 — npm run db:seed-subjects : niveaux et matières de référence (db/reference/subjects.json).
// Idempotent et respectueux des modifications : un code déjà présent n'est jamais réécrit (l'administrateur
// a pu renommer ou archiver la matière). Ne crée AUCUNE inscription ni aucun résultat.
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { openDb, closeDb, type Sql } from './pool.js';

export const REFERENCE_FILE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'db', 'reference', 'subjects.json');

const referenceSchema = z.object({
  source: z.string(),
  levels: z.array(z.object({ code: z.string(), name: z.string(), sort_order: z.number().int(), year: z.number().int().min(1).max(3).optional(), semester: z.enum(['S1', 'S2']).optional() })),
  subjects: z.array(z.object({
    code: z.string(),
    name: z.string(),
    level: z.string().nullable(),
    kt_course_slug: z.string().optional(),
  }).passthrough()),
});
export type SubjectReference = z.infer<typeof referenceSchema>;

export function loadReference(file: string = REFERENCE_FILE): SubjectReference {
  return referenceSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export interface SeedSubjectsReport { levelsCreated: number; subjectsCreated: number; levels: number; subjects: number }

export async function seedSubjects(sql: Sql, ref: SubjectReference = loadReference()): Promise<SeedSubjectsReport> {
  return sql.begin(async (tx) => {
    let levelsCreated = 0;
    let subjectsCreated = 0;
    // NIVEAU (migration 019) : un niveau de même année et même semestre déjà présent (ex. ING1-S1) tient lieu de
    // celui du fichier ; il n'est pas recréé sous un autre code.
    const levelId = new Map<string, string | null>();
    for (const l of ref.levels) {
      const y = l.year ?? null;
      const sem = l.semester ?? null;
      const r = await tx<{ id: string }[]>`
        insert into academic_levels (code, name, sort_order, year, semester)
        select ${l.code}, ${l.name}, ${l.sort_order}, ${y}::smallint, ${sem}::text
        where not exists (select 1 from academic_levels where code = ${l.code}
                          or (${y}::smallint is not null and year = ${y}::smallint and semester = ${sem}::text))
        returning id`;
      levelsCreated += r.length;
      const [found] = await tx<{ id: string }[]>`
        select id from academic_levels where code = ${l.code}
           or (${y}::smallint is not null and year = ${y}::smallint and semester = ${sem}::text)
        order by (code = ${l.code}) desc limit 1`;
      levelId.set(l.code, found?.id ?? null);
    }
    for (const s of ref.subjects) {
      const lvl = s.level ? levelId.get(s.level) ?? null : null;
      const r = await tx`
        insert into subjects (code, name, level_id, kt_course_slug)
        values (${s.code}, ${s.name}, ${lvl}::uuid, ${s.kt_course_slug ?? null})
        on conflict (code) do nothing returning id`;
      subjectsCreated += r.length;
    }
    const [counts] = await tx<{ levels: number; subjects: number }[]>`
      select (select count(*)::int from academic_levels) as levels, (select count(*)::int from subjects) as subjects`;
    return { levelsCreated, subjectsCreated, ...counts };
  }) as Promise<SeedSubjectsReport>;
}

async function main(): Promise<void> {
  const useTest = process.argv.includes('--test');
  const url = useTest ? process.env.DATABASE_URL_TEST : (process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL);
  if (!url) {
    console.error('Aucune base configurée : définir DATABASE_URL_DIRECT (ou DATABASE_URL) dans server/.env.');
    process.exitCode = 1;
    return;
  }
  const sql = openDb(url);
  try {
    const r = await seedSubjects(sql);
    console.log(`Niveaux : ${r.levelsCreated} créé(s), ${r.levels} au total`);
    console.log(`Matières : ${r.subjectsCreated} créée(s), ${r.subjects} au total`);
  } catch (err) {
    console.error(`Échec du seed des matières (code ${(err as { code?: string }).code ?? 'inconnu'}). Migrations appliquées ?`);
    process.exitCode = 1;
  } finally {
    await closeDb(sql);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
