// DB.1 — migrations SQL versionnées : `npm run db:migrate`.
// Utilise DATABASE_URL_DIRECT (sans pooling), à défaut DATABASE_URL. Relançable sans effet.
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import 'dotenv/config';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDb, closeDb, type Sql } from './pool.js';

export const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'db', 'migrations');

export interface MigrationReport {
  applied: string[];
  skipped: number;
}

/** Applique les migrations non encore présentes, chacune dans sa propre transaction. */
export async function migrate(sql: Sql, dir: string = MIGRATIONS_DIR): Promise<MigrationReport> {
  await sql`create table if not exists schema_migrations (
    version text primary key,
    applied_at timestamptz not null default now()
  )`;
  const files = readdirSync(dir).filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f)).sort();
  const done = new Set((await sql<{ version: string }[]>`select version from schema_migrations`).map((r) => r.version));
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const text = readFileSync(join(dir, file), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`insert into schema_migrations (version) values (${file})`;
    });
    applied.push(file);
  }
  return { applied, skipped: files.length - applied.length };
}

async function main(): Promise<void> {
  // --test : migre la base de test (DATABASE_URL_TEST) au lieu de la base de développement.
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
    const report = await migrate(sql);
    console.log(`Migrations appliquées : ${report.applied.length ? report.applied.join(', ') : 'aucune (déjà à jour)'}`);
    console.log(`Migrations déjà présentes : ${report.skipped}`);
  } catch (err) {
    // Pas de message brut : il peut contenir l'adresse de connexion.
    console.error(`Échec des migrations (code ${(err as { code?: string }).code ?? 'inconnu'}).`);
    process.exitCode = 1;
  } finally {
    await closeDb(sql);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main();
}
