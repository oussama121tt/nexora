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
  return { skills: await count('skills'), questions: await count('questions'), question_skills: await count('question_skills') };
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (!url) {
    console.error('Aucune base configurée : définir DATABASE_URL_DIRECT (ou DATABASE_URL) dans server/.env.');
    process.exitCode = 1;
    return;
  }
  const sql = openDb(url);
  try {
    const counts = await seed(sql);
    console.log(`Lignes par table : skills=${counts.skills}, questions=${counts.questions}, question_skills=${counts.question_skills}`);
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
