// RAG.1 — commandes :
//   npm run rag:ingest -- --root "D:\cours\S1" [--subject bases-de-donnees] [--code] [--ocr] [--no-embed] [--dry-run] [--report rapport-rag]
//   npm run rag:bench  -- [--sample 32] [--batch 8]      (mesure bge-m3 sur CPU : temps et mémoire, sans rien écrire)
//   --test (les deux commandes) : base de test (DATABASE_URL_TEST) au lieu de la base de développement (SYNC.3).
// Les dossiers de --root sont reliés aux matières par db/reference/subjects.json (champ source_folder).
import 'dotenv/config';
import { OCR_DEFAULTS, TesseractOcr } from './ocr.js';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, closeDb } from '../db/pool.js';
import { OllamaEmbedder, embedInput } from './embed.js';
import { ingestSubject, type SubjectReport } from './ingest.js';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const here = dirname(fileURLToPath(import.meta.url));
const embedUrl = process.env.RAG_EMBED_URL || 'http://localhost:11434';
const embedName = process.env.RAG_EMBED_MODEL || 'bge-m3';
const embedKeepAlive = process.env.RAG_EMBED_KEEP_ALIVE || undefined;

function markdown(reports: SubjectReport[], unmapped: string[]): string {
  const lines = ['# Rapport d’indexation RAG', '', `Date : ${new Date().toISOString()}`, ''];
  for (const r of reports) {
    const d = r.documents;
    const count = (s: string) => d.filter((x) => x.status === s).length;
    lines.push(`## ${r.subject}`, '',
      `- Indexés en entier : ${count('indexed')} · partiellement : ${count('partial')} · ignorés (sans texte) : ${count('ignored') - d.filter((x) => x.action === 'deleted').length} · non pris en charge : ${count('unsupported')} · erreurs : ${count('error')} · supprimés : ${d.filter((x) => x.action === 'deleted').length}`,
      `- Passages : ${d.reduce((s, x) => s + (x.action === 'deleted' ? 0 : x.chunks), 0)} · embeddings calculés : ${r.embedded} · restant à calculer : ${r.embedPending}${r.embedError ? ` · ERREUR embeddings : ${r.embedError}` : ''}`,
      `- Durée : ${r.seconds.toFixed(1)} s`, '');
    const unsupported = d.filter((x) => x.status === 'unsupported');
    if (unsupported.length) {
      const byReason = new Map<string, number>();
      for (const x of unsupported) byReason.set(x.reason ?? '', (byReason.get(x.reason ?? '') ?? 0) + 1);
      lines.push(`- Non pris en charge (détail dans le JSON) : ${[...byReason].map(([r, n]) => `${n} × ${r}`).join(' ; ')}`, '');
    }
    const ocr = d.flatMap((x) => (x.ocr ?? []).map((o) => ({ path: x.path, ...o })));
    if (ocr.length) {
      lines.push(`- OCR : ${ocr.filter((o) => o.kept).length} page(s) gardée(s), ${ocr.filter((o) => !o.kept).length} écartée(s) (texte à vérifier : marqué « OCR » pour l’étudiant et l’enseignant)`, '',
        '| Fichier | Page | Confiance | Gardée | Raison |', '|---|---|---|---|---|',
        ...ocr.map((o) => `| ${o.path} | ${o.label} | ${o.confidence ?? '—'} | ${o.kept ? 'oui' : 'non'} | ${o.reason ?? ''} |`), '');
    }
    const problems = d.filter((x) => x.status !== 'indexed' && x.status !== 'unsupported');
    if (problems.length) {
      lines.push('| Fichier | État | Raison | Unités vides | Unités mal extraites |', '|---|---|---|---|---|');
      for (const x of problems) lines.push(`| ${x.path} | ${x.status}${x.action === 'deleted' ? ' (supprimé)' : ''} | ${x.reason ?? ''} | ${x.empty.slice(0, 12).join(', ')}${x.empty.length > 12 ? ` … (${x.empty.length})` : ''} | ${x.garbled.join(', ')} |`);
      lines.push('');
    }
  }
  if (unmapped.length) lines.push('## Dossiers non reliés à une matière', '', ...unmapped.map((u) => `- ${u}`), '');
  lines.push('Sans --ocr, le contenu des pages vides (scans, images) n’est pas disponible pour le RAG.');
  return lines.join('\n');
}

/** SYNC.3 — --test : base de test (DATABASE_URL_TEST) et seulement elle, comme db:migrate:test et db:seed-* --test. */
function databaseUrl(): string {
  const url = flag('test') ? process.env.DATABASE_URL_TEST : process.env.DATABASE_URL;
  if (!url) throw new Error(flag('test') ? 'DATABASE_URL_TEST absente (server/.env)' : 'DATABASE_URL absente (server/.env)');
  return url;
}

async function ingest(): Promise<void> {
  const root = opt('root');
  if (!root || !existsSync(root)) throw new Error('--root <dossier des cours> obligatoire (dossier qui contient un dossier par matière)');
  const ref = JSON.parse(readFileSync(join(here, '..', '..', 'db', 'reference', 'subjects.json'), 'utf-8')) as { subjects: Array<{ code: string; source_folder?: string }> };
  const byFolder = new Map(ref.subjects.filter((s) => s.source_folder).map((s) => [s.source_folder!.normalize('NFC'), s.code]));
  const url = databaseUrl();
  const sql = openDb(url);
  const embedder = flag('no-embed') ? null : new OllamaEmbedder(embedUrl, embedName, undefined, embedKeepAlive);
  // RAG.3 — --ocr : pages de PDF sans texte lues par Tesseract (français), seuils de server/.env.
  const ocr = flag('ocr') ? new TesseractOcr(Number(process.env.RAG_OCR_MIN_CONFIDENCE || OCR_DEFAULTS.minConfidence), Number(process.env.RAG_OCR_MAX_PAGES || OCR_DEFAULTS.maxPages)) : undefined;
  const reports: SubjectReport[] = [];
  const unmapped: string[] = [];
  try {
    for (const folder of readdirSync(root).sort()) {
      if (!statSync(join(root, folder)).isDirectory()) continue;
      const code = byFolder.get(folder.normalize('NFC'));
      if (!code) { unmapped.push(folder); continue; }
      if (opt('subject') && opt('subject') !== code) continue;
      const [subject] = await sql<{ id: string; name: string }[]>`select id, name from subjects where code = ${code}`;
      if (!subject) { unmapped.push(`${folder} (matière ${code} absente : npm run db:seed-subjects)`); continue; }
      console.log(`\n== ${subject.name}`);
      reports.push(await ingestSubject(sql, { subjectId: subject.id, subjectName: subject.name, root: join(root, folder), embedder, dryRun: flag('dry-run'), code: flag('code'), ocr, log: (m) => console.log(`  ${m}`) }));
    }
  } finally {
    await ocr?.close();
    await closeDb(sql);
  }
  const md = markdown(reports, unmapped);
  const out = opt('report') ?? 'rapport-rag';
  writeFileSync(`${out}.md`, md);
  writeFileSync(`${out}.json`, JSON.stringify({ reports, unmapped }, null, 2));
  console.log(`\n${md}\n\nRapport écrit : ${out}.md et ${out}.json`);
}

async function bench(): Promise<void> {
  const url = databaseUrl();
  const n = Number(opt('sample') ?? 32);
  const batch = Number(opt('batch') ?? 8);
  const sql = openDb(url);
  let rows: Array<{ heading: string | null; content: string }>;
  try {
    rows = await sql`select heading, content from rag_chunks order by md5(id::text) limit ${n}`;
  } finally {
    await closeDb(sql);
  }
  if (!rows.length) throw new Error('aucun passage en base : lancer d’abord rag:ingest -- --no-embed');
  const embedder = new OllamaEmbedder(embedUrl, embedName, undefined, embedKeepAlive);
  console.log(`Échantillon : ${rows.length} passages (${Math.round(rows.reduce((s, r) => s + r.content.length, 0) / rows.length)} caractères en moyenne), lots de ${batch}, modèle ${embedder.model}`);
  const warm = Date.now();
  await embedder.embed([embedInput(rows[0].heading, rows[0].content)]);
  console.log(`Premier appel (chargement du modèle compris) : ${((Date.now() - warm) / 1000).toFixed(1)} s`);
  const t0 = Date.now();
  let dims = 0;
  for (let i = 0; i < rows.length; i += batch) {
    const v = await embedder.embed(rows.slice(i, i + batch).map((r) => embedInput(r.heading, r.content)));
    dims = v[0].length;
  }
  const s = (Date.now() - t0) / 1000;
  const ps = await fetch(`${embedUrl}/api/ps`).then((r) => r.json()).catch(() => null) as { models?: Array<{ name: string; size: number; size_vram: number }> } | null;
  const mem = ps?.models?.find((m) => m.name.startsWith(embedName));
  const [{ total }] = await (async () => { const q = openDb(url); try { return await q<{ total: number }[]>`select count(*)::int as total from rag_chunks`; } finally { await closeDb(q); } })();
  console.log(`Débit : ${(rows.length / s).toFixed(2)} passages/s (${(s / rows.length * 1000).toFixed(0)} ms par passage), dimension ${dims}`);
  console.log(`Mémoire du modèle chargé (Ollama /api/ps) : ${mem ? `${(mem.size / 1e9).toFixed(2)} Go` : 'inconnue'}`);
  console.log(`Estimation pour les ${total} passages en base : ${(total / (rows.length / s) / 60).toFixed(1)} min`);
}

const cmd = args[0];
(cmd === 'bench' ? bench() : ingest()).catch((e: Error) => { console.error(`✗ ${e.message}`); process.exit(1); });
