// EX.1 — npm run db:seed-exercises : compétences de « Programmation Python » (content/python/parcours.json)
// et exercices de content/python/exercices/** dans la banque. Idempotent et respectueux des modifications :
// un code déjà présent n'est jamais réécrit. Ne crée AUCUNE tentative ni aucun résultat.
// Prérequis : db:migrate, db:seed (catalogue gi-v1), db:seed-subjects (matière programmation-python).
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import 'dotenv/config';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import { openDb, closeDb, type Sql } from './pool.js';
import { contentExerciseSchema, fromContentFile, type ContentExercise } from '../learning/exerciseSchema.js';
import { DEFAULT_KT_CATALOG } from '../kt/catalogue.js';

/** Statut à l'import : brouillon si le fichier le demande (contenu proposé, à relire par un enseignant) ou pour le type « code ». */
export function importStatus(x: { type: string; statut?: 'brouillon' | 'publie' }): 'draft' | 'published' {
  return x.statut === 'brouillon' || x.type === 'code' ? 'draft' : 'published';
}

export const CONTENT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'content', 'python');
export const PYTHON_SUBJECT_CODE = 'programmation-python';

const parcoursSchema = z.object({
  cours: z.string(),
  parts: z.array(z.object({ id: z.string(), titre: z.string(), competences: z.array(z.string()) })),
}).passthrough();

/** Code de compétence pour un identifiant du modèle gi-v1. */
export const competencyCodeFor = (ktSkillId: string) => `gi-${ktSkillId}`;

export class SeedExercisesError extends Error {}

function listJson(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listJson(full));
    else if (name.endsWith('.json')) out.push(full);
  }
  return out;
}

/** Lit et valide tous les exercices du dossier de contenu (erreur à la première anomalie, avec le fichier). */
export function loadContentExercises(dir: string = join(CONTENT_DIR, 'exercices')): ContentExercise[] {
  return listJson(dir).map((file) => {
    const parsed = contentExerciseSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
    if (!parsed.success) throw new SeedExercisesError(`${file} : ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    return parsed.data as ContentExercise;
  });
}

export interface SeedExercisesReport { competenciesCreated: number; exercisesCreated: number; competencies: number; exercises: number; drafts: number }

export async function seedExercises(sql: Sql, opts: { contentDir?: string; catalog?: string } = {}): Promise<SeedExercisesReport> {
  const contentDir = opts.contentDir ?? CONTENT_DIR;
  const catalog = opts.catalog ?? DEFAULT_KT_CATALOG;
  const parcours = parcoursSchema.parse(JSON.parse(readFileSync(join(contentDir, 'parcours.json'), 'utf8')));
  const exercises = loadContentExercises(join(contentDir, 'exercices'));

  return sql.begin(async (tx) => {
    const [subject] = await tx<{ id: string }[]>`select id from subjects where code = ${PYTHON_SUBJECT_CODE}`;
    if (!subject) throw new SeedExercisesError(`matière ${PYTHON_SUBJECT_CODE} absente : lancer npm run db:seed-subjects`);

    let competenciesCreated = 0;
    let order = 0;
    for (const part of parcours.parts) {
      for (const ktId of part.competences) {
        order += 1;
        const [skill] = await tx<{ name: string }[]>`
          select name from skills where catalog_version = ${catalog} and model_id = ${ktId}`;
        if (!skill) throw new SeedExercisesError(`compétence ${ktId} absente du catalogue ${catalog} : lancer npm run db:seed`);
        const r = await tx`
          insert into competencies (subject_id, code, name, group_name, kt_skill_id, sort_order)
          values (${subject.id}, ${competencyCodeFor(ktId)}, ${skill.name}, ${part.titre}, ${ktId}, ${order})
          on conflict (subject_id, code) do nothing returning id`;
        competenciesCreated += r.length;
      }
    }

    let exercisesCreated = 0;
    for (const x of exercises) {
      const { content, answer } = fromContentFile(x);
      const status = importStatus(x);
      const inserted = await tx<{ id: string }[]>`
        insert into exercises (subject_id, code, type, difficulty, statement, content, answer, hints, explanation,
                               status, origin, author_name, published_at)
        values (${subject.id}, ${x.id}, ${x.type}, ${x.difficulte}, ${x.enonce}, ${tx.json(content as never)},
                ${tx.json(answer as never)}, ${tx.json(x.indices)}, ${x.explication}, ${status}, 'content', ${x.auteur},
                ${status === 'published' ? new Date() : null})
        on conflict (code) do nothing returning id`;
      if (!inserted.length) continue;
      exercisesCreated += 1;
      for (const ktId of x.competences) {
        const [c] = await tx<{ id: string }[]>`
          select id from competencies where subject_id = ${subject.id} and code = ${competencyCodeFor(ktId)}`;
        if (!c) throw new SeedExercisesError(`${x.id} : compétence ${ktId} hors du parcours (content/python/parcours.json)`);
        await tx`insert into exercise_competencies (exercise_id, competency_id) values (${inserted[0].id}, ${c.id}) on conflict do nothing`;
      }
    }

    const [counts] = await tx<{ competencies: number; exercises: number; drafts: number }[]>`
      select (select count(*)::int from competencies where subject_id = ${subject.id}) as competencies,
             (select count(*)::int from exercises where subject_id = ${subject.id}) as exercises,
             (select count(*)::int from exercises where subject_id = ${subject.id} and status = 'draft') as drafts`;
    return { competenciesCreated, exercisesCreated, ...counts };
  }) as Promise<SeedExercisesReport>;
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
    const r = await seedExercises(sql, { catalog: process.env.KT_CATALOG || DEFAULT_KT_CATALOG });
    console.log(`Compétences Python : ${r.competenciesCreated} créée(s), ${r.competencies} au total`);
    console.log(`Exercices : ${r.exercisesCreated} créé(s), ${r.exercises} au total (${r.drafts} en brouillon, à relire et publier par un enseignant dans /prof/exercices)`);
  } catch (err) {
    if (err instanceof SeedExercisesError) console.error(`Import impossible : ${err.message}`);
    else console.error(`Échec de l'import (code ${(err as { code?: string }).code ?? 'inconnu'}). Migrations appliquées ?`);
    process.exitCode = 1;
  } finally {
    await closeDb(sql);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
