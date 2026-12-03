// PERF.2 — npm run perf:rtt : aller-retour vers la base (select 1 sur une connexion déjà ouverte), base de
// développement et base de test. Plancher de toute requête du serveur : chaque requête SQL attendue coûte au moins ça.
// N'affiche aucune adresse ni valeur de connexion.
import { config } from '../../src/config.js';
import { openDb } from '../../src/db/pool.js';
import { stats } from './lib.js';

const N = Number(process.argv[process.argv.indexOf('--n') + 1]) || 50;
const out: Record<string, unknown> = {};
for (const [name, url] of [['développement', process.env.DATABASE_URL], ['test', config.DATABASE_URL_TEST]] as const) {
  if (!url) { out[name] = 'non configurée'; continue; }
  const sql = openDb(url);
  try {
    await sql`select 1`; // ouverture de la connexion (non comptée)
    const ms: number[] = [];
    for (let i = 0; i < N; i += 1) { const t = performance.now(); await sql`select 1`; ms.push(performance.now() - t); }
    // Requête avec paramètre (comme celles de l'application) : avec DB_PREPARE=0, postgres.js la décrit d'abord
    // (Parse/Describe), puis l'exécute : deux allers-retours ; avec les instructions préparées (défaut), un seul.
    const param: number[] = [];
    for (let i = 0; i < N; i += 1) { const t = performance.now(); await sql`select ${i}::int as n`; param.push(performance.now() - t); }
    out[name] = { select1: stats(ms), avecParametre: stats(param) };
  } finally {
    await sql.end({ timeout: 2 }).catch(() => undefined);
  }
}
console.log(JSON.stringify({ date: new Date().toISOString(), n: N, rttMs: out }, null, 1));
