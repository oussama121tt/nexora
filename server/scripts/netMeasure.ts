// NET.1 — mesure des connexions à la base avec la configuration réelle de l'application.
// Usage : node --import tsx scripts/netMeasure.ts A   (réglages par défaut de Node)
//         node --import tsx scripts/netMeasure.ts B   (dns ipv4first + délai de tentative 2000 ms)
// N'affiche jamais d'adresse, d'hôte ni de valeur de connexion : seulement des codes et familles d'adresse.
// Ce script n'est importé par aucune commande de l'application.
import dns from 'node:dns';
import net from 'node:net';
import { config } from '../src/config.js';
import { openDb } from '../src/db/pool.js';
import { createAuthPool } from '../src/auth/config.js';

const series = (process.argv[2] ?? 'A').toUpperCase();
const ITERATIONS = 40;

if (series === 'B') {
  dns.setDefaultResultOrder('ipv4first');
  net.setDefaultAutoSelectFamilyAttemptTimeout(2000);
}

const url = config.DATABASE_URL_TEST;
if (!url) {
  console.log('DATABASE_URL_TEST absent');
  process.exit(1);
}

interface Attempt {
  ok: boolean;
  ms: number;
  name?: string;
  code?: string;
  inner?: string[];
}

/** Famille d'une erreur interne, sans jamais afficher l'adresse. */
function familyOf(e: { address?: unknown }): string {
  if (typeof e.address !== 'string' || e.address === '') return 'famille inconnue';
  return net.isIPv6(e.address) ? 'IPv6' : 'IPv4';
}

function describe(err: unknown): Pick<Attempt, 'name' | 'code' | 'inner'> {
  const e = err as { name?: string; code?: string; errors?: Array<{ code?: string; address?: string; name?: string }> };
  const out: Pick<Attempt, 'name' | 'code' | 'inner'> = { name: e?.name ?? 'inconnue', code: e?.code };
  if (Array.isArray(e?.errors)) {
    out.inner = e.errors.map((x) => `${x.code ?? x.name ?? 'sans-code'} (${familyOf(x)})`);
  }
  return out;
}

async function sqlAttempt(): Promise<Attempt> {
  const t = Date.now();
  const sql = openDb(url!);
  try {
    await sql`select 1`;
    return { ok: true, ms: Date.now() - t };
  } catch (err) {
    return { ok: false, ms: Date.now() - t, ...describe(err) };
  } finally {
    await sql.end({ timeout: 2 }).catch(() => undefined);
  }
}

async function pgAttempt(): Promise<Attempt> {
  const t = Date.now();
  const pool = createAuthPool(url!);
  try {
    const client = await pool.connect();
    await client.query('select 1');
    client.release();
    return { ok: true, ms: Date.now() - t };
  } catch (err) {
    return { ok: false, ms: Date.now() - t, ...describe(err) };
  } finally {
    await pool.end().catch(() => undefined);
  }
}

function summarize(label: string, results: Attempt[]): void {
  const ok = results.filter((r) => r.ok);
  const fail = results.filter((r) => !r.ok);
  const okMs = ok.map((r) => r.ms).sort((a, b) => a - b);
  const kinds = new Map<string, number>();
  for (const f of fail) {
    const key = `${f.name}/${f.code ?? '-'}${f.inner ? ` [${f.inner.join(', ')}]` : ''}`;
    kinds.set(key, (kinds.get(key) ?? 0) + 1);
  }
  console.log(`${label} : succès ${ok.length}/${results.length}, échecs ${fail.length}`);
  if (okMs.length) console.log(`${label} : durée succès ms — min ${okMs[0]}, médiane ${okMs[Math.floor(okMs.length / 2)]}, max ${okMs[okMs.length - 1]}`);
  for (const [k, n] of kinds) console.log(`${label} : échec x${n} : ${k}`);
}

console.log(`Série ${series} — Node ${process.version}`);
console.log(`autoSelectFamily=${net.getDefaultAutoSelectFamily()} attemptTimeout=${net.getDefaultAutoSelectFamilyAttemptTimeout()} dnsOrder=${dns.getDefaultResultOrder()}`);

const sqlResults: Attempt[] = [];
const pgResults: Attempt[] = [];
for (let i = 0; i < ITERATIONS; i++) {
  sqlResults.push(await sqlAttempt());
  pgResults.push(await pgAttempt());
}
summarize(`postgres.js`, sqlResults);
summarize(`pg (Better Auth)`, pgResults);
