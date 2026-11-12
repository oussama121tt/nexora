// DB.1 — données de référence : compétences et questions du jeu de démonstration (simpleKT).
// `npm run db:seed` : idempotent (ON CONFLICT DO NOTHING). Source : ml/nexora-kt-simplekt/model.
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDb, closeDb, type Sql } from './pool.js';

export const COURSE = 'demo-assistments';
const MODEL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'ml', 'nexora-kt-simplekt', 'model');
const CHUNK = 1000;

interface SkillRow { id: string; name: string }
interface QuestionEntry { k?: unknown[] }

export interface SeedCounts {
  skills: number;
  questions: number;
  question_skills: number;
  /** KT.4b : compétences du catalogue gi-v1 (Génie Informatique) */
  skills_gi_v1: number;
  /** KT.4c : noms des compétences parentes gi-v1 */
  concepts_gi_v1: number;
}

/** KT.4b — dossier du modèle Génie Informatique v1 (skills.fr.json : noms français, cours, parents). */
export const GI_MODEL_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'ml', 'nexora-kt-simplekt', 'model-gi-v1');
export const GI_CATALOG = 'gi-v1';

interface FrSkillRow {
  id: string;
  name_fr: string;
  course_slug: string | null;
  course_fr: string;
  parent: string | null;
}

/**
 * KT.4b — catalogue gi-v1. Idempotent (upsert par identifiant « gi-v1:<id> »).
 * L'identifiant du moteur est gardé dans model_id ; rien n'est supprimé.
 */
export async function seedCatalogueGi(sql: Sql, modelDir: string = GI_MODEL_DIR): Promise<number> {
  const rows = JSON.parse(readFileSync(join(modelDir, 'skills.fr.json'), 'utf8')) as FrSkillRow[];
  const values = rows.map((r) => ({
    id: `${GI_CATALOG}:${r.id}`,
    name: r.name_fr,
    course: r.course_slug ?? r.course_fr,
    catalog_version: GI_CATALOG,
    model_id: r.id,
    course_slug: r.course_slug,
    course_fr: r.course_fr,
    parent_model_id: r.parent,
  }));
  await sql.begin(async (tx) => {
    for (let i = 0; i < values.length; i += CHUNK) {
      await tx`
        insert into skills ${tx(values.slice(i, i + CHUNK), 'id', 'name', 'course', 'catalog_version', 'model_id', 'course_slug', 'course_fr', 'parent_model_id')}
        on conflict (id) do update set
          name = excluded.name,
          course = excluded.course,
          model_id = excluded.model_id,
          course_slug = excluded.course_slug,
          course_fr = excluded.course_fr,
          parent_model_id = excluded.parent_model_id`;
    }
  });
  const [row] = await sql<{ n: number }[]>`select count(*)::int as n from skills where catalog_version = ${GI_CATALOG}`;
  return row.n;
}

interface ConceptRow {
  id: string;
  name_fr: string;
  parent: string | null;
}

/** KT.4c — noms des ancêtres (compétences parentes) du catalogue gi-v1. Idempotent (upsert). */
export async function seedConceptsGi(sql: Sql, modelDir: string = GI_MODEL_DIR): Promise<number> {
  const rows = JSON.parse(readFileSync(join(modelDir, 'concepts.fr.json'), 'utf8')) as ConceptRow[];
  const values = rows.map((r) => ({ catalog_version: GI_CATALOG, concept_id: r.id, name: r.name_fr, parent_id: r.parent }));
  await sql.begin(async (tx) => {
    for (let i = 0; i < values.length; i += CHUNK) {
      await tx`
        insert into kt_concepts ${tx(values.slice(i, i + CHUNK), 'catalog_version', 'concept_id', 'name', 'parent_id')}
        on conflict (catalog_version, concept_id) do update set name = excluded.name, parent_id = excluded.parent_id`;
    }
  });
  const [row] = await sql<{ n: number }[]>`select count(*)::int as n from kt_concepts where catalog_version = ${GI_CATALOG}`;
  return row.n;
}

export async function seed(sql: Sql, modelDir: string = MODEL_DIR): Promise<SeedCounts> {
  const skillsRaw = JSON.parse(readFileSync(join(modelDir, 'skills.json'), 'utf8')) as SkillRow[];
  const questionsRaw = JSON.parse(readFileSync(join(modelDir, 'questions.json'), 'utf8')) as Record<string, QuestionEntry>;

  const skills = skillsRaw.map((s) => ({ id: String(s.id), name: String(s.name), course: COURSE }));
  const questions: { id: string; statement: null; course: string }[] = [];
  const links: { question_id: string; skill_id: string }[] = [];
  for (const [id, entry] of Object.entries(questionsRaw)) {
    questions.push({ id, statement: null, course: COURSE });
    for (const k of entry.k ?? []) links.push({ question_id: id, skill_id: String(k) });
  }

  await sql.begin(async (tx) => {
    for (let i = 0; i < skills.length; i += CHUNK) {
      await tx`insert into skills ${tx(skills.slice(i, i + CHUNK), 'id', 'name', 'course')} on conflict (id) do nothing`;
    }
    for (let i = 0; i < questions.length; i += CHUNK) {
      await tx`insert into questions ${tx(questions.slice(i, i + CHUNK), 'id', 'statement', 'course')} on conflict (id) do nothing`;
    }
    for (let i = 0; i < links.length; i += CHUNK) {
      await tx`insert into question_skills ${tx(links.slice(i, i + CHUNK), 'question_id', 'skill_id')} on conflict do nothing`;
    }
  });

  const count = async (table: 'skills' | 'questions' | 'question_skills') => {
    const [row] = await sql<{ n: number }[]>`select count(*)::int as n from ${sql(table)}`;
    return row.n;
  };
  const giCount = await seedCatalogueGi(sql);
  const conceptCount = await seedConceptsGi(sql);
  return {
    concepts_gi_v1: conceptCount,
    skills: await count('skills'),
    questions: await count('questions'),
    question_skills: await count('question_skills'),
    skills_gi_v1: giCount,
  };
}

async function main(): Promise<void> {
  // --test : seed de la base de test (DATABASE_URL_TEST) au lieu de la base de développement.
  const useTest = process.argv.includes('--test');
  const url = useTest ? process.env.DATABASE_URL_TEST : (process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL);
  if (!url) {
    console.error(useTest
      ? 'Base de test absente : définir DATABASE_URL_TEST dans server/.env.'
      : 'Aucune base configurée : définir DATABASE_URL_DIRECT (ou DATABASE_URL) dans server/.env.');
    process.exitCode = 1;
    return;
  }
  const sql = openDb(url);
  try {
    const counts = await seed(sql);
    console.log(`Lignes par table : skills=${counts.skills}, questions=${counts.questions}, question_skills=${counts.question_skills}`);
    console.log(`Catalogue gi-v1 : compétences=${counts.skills_gi_v1}, compétences parentes=${counts.concepts_gi_v1}`);
  } catch (err) {
    console.error(`Échec du seed (code ${(err as { code?: string }).code ?? 'inconnu'}). Migrations appliquées ?`);
    process.exitCode = 1;
  } finally {
    await closeDb(sql);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
