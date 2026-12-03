// RAG.1 — indexation et recherche sur Postgres réel (embeddings factices déterministes) : nouveau / inchangé /
// modifié / supprimé, reprise des embeddings après une panne, filtre des matières AVANT classement, mode dégradé,
// vecteurs d'un autre modèle jamais comparés. Ignoré sans DATABASE_URL. Matières « test-rag- ».
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { ingestSubject, embedPending } from './ingest.js';
import { RagSearch } from './search.js';
import { normalize, type Embedder } from './embed.js';
import { makeDocx, makePdf } from './testFixtures.js';

const URL = process.env.DATABASE_URL;
const P = 'test-rag-';
const describeDb = URL ? describe : describe.skip;

/** Embedding factice : sac de mots haché sur 64 dimensions (des textes proches ont des vecteurs proches). */
function bagOfWords(text: string): number[] {
  const v = new Array(64).fill(0);
  for (const w of text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z]{4,}/g) ?? []) {
    let h = 0;
    for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    v[h % 64] += 1;
  }
  return normalize(v);
}
class FakeEmbedder implements Embedder {
  calls = 0;
  failAfter = Infinity;
  constructor(readonly model = 'test:bow') {}
  async embed(texts: string[]): Promise<number[][]> {
    this.calls += 1;
    if (this.calls > this.failAfter) throw new Error('panne simulée');
    return texts.map(bagOfWords);
  }
}

const NORMAL = 'Une relation est en troisième forme normale si elle est en deuxième forme normale et si aucun attribut non clé ne dépend transitivement de la clé primaire.';
const JOIN = 'La jointure interne relie deux tables sur une colonne commune ; la jointure externe garde aussi les lignes sans correspondance dans l’autre table.';
const ROUTER = 'La mémoire NVRAM du routeur contient le fichier de configuration de démarrage, conservé après une coupure de courant.';

describeDb('RAG.1 : indexation et recherche (Postgres réel)', () => {
  let sql: Sql;
  let dir = '';
  let bd = '';
  let net = '';
  const ids = new Map<string, string>();

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await sql`delete from subjects where code like ${P + '%'}`;
    for (const code of ['bd', 'net']) {
      const [r] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + code}, ${'Matière ' + code}) returning id::text`;
      ids.set(code, r.id);
    }
    dir = mkdtempSync(join(tmpdir(), 'rag-int-'));
    bd = join(dir, 'bd');
    net = join(dir, 'net');
    mkdirSync(join(bd, 'Cours'), { recursive: true });
    mkdirSync(net, { recursive: true });
    writeFileSync(join(bd, 'Cours', 'normalisation.pdf'), makePdf([['Normalisation', NORMAL], []]));
    writeFileSync(join(bd, 'Cours', 'jointures.docx'), await makeDocx([{ h: 'Jointures' }, { p: JOIN }]));
    writeFileSync(join(bd, 'script.sql'), 'select 1;');
    writeFileSync(join(net, 'routeur.pdf'), makePdf([['Routeur', ROUTER]]));
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    if (!sql) return;
    try { await sql`delete from subjects where code like ${P + '%'}`; } finally { await closeDb(sql); }
  });

  it('première indexation : documents, page vide signalée, fichier de code non pris en charge', async () => {
    const r = await ingestSubject(sql, { subjectId: ids.get('bd')!, subjectName: 'bd', root: bd, embedder: null });
    const byPath = new Map(r.documents.map((d) => [d.path, d]));
    expect(byPath.get('Cours/normalisation.pdf')).toMatchObject({ action: 'new', status: 'partial', empty: ['p. 2'], chunks: 1 });
    expect(byPath.get('Cours/jointures.docx')).toMatchObject({ action: 'new', status: 'indexed' });
    expect(byPath.get('script.sql')).toMatchObject({ status: 'unsupported', reason: expect.stringMatching(/code/) });
    expect(r.embedPending).toBe(2);
    await ingestSubject(sql, { subjectId: ids.get('net')!, subjectName: 'net', root: net, embedder: null });
  });

  it('relancer sans changement : rien de recalculé, aucun doublon', async () => {
    const r = await ingestSubject(sql, { subjectId: ids.get('bd')!, subjectName: 'bd', root: bd, embedder: null });
    expect(r.documents.filter((d) => d.status !== 'unsupported').map((d) => d.action)).toEqual(['unchanged', 'unchanged']);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_chunks where subject_id = ${ids.get('bd')!}`;
    expect(n).toBe(2);
  });

  it('embeddings : panne au milieu puis reprise, sans recalcul des passages déjà faits', async () => {
    const e = new FakeEmbedder();
    e.failAfter = 1;
    // Lots d'un passage : le 1er réussit, le 2e tombe en panne.
    await expect(embedPending(sql, ids.get('bd')!, e, 1)).rejects.toThrow('panne simulée');
    const [{ done }] = await sql<{ done: number }[]>`select count(*)::int as done from rag_chunks where subject_id = ${ids.get('bd')!} and embed_model = 'test:bow'`;
    expect(done).toBe(1);
    const e2 = new FakeEmbedder();
    expect(await embedPending(sql, ids.get('bd')!, e2, 1)).toEqual({ embedded: 1, pending: 0 });
    await embedPending(sql, ids.get('net')!, e2, 8);
    const docs = await sql<{ embed_model: string | null }[]>`select embed_model from rag_documents where subject_id = ${ids.get('bd')!}`;
    expect(docs.every((d) => d.embed_model === 'test:bow')).toBe(true);
  });

  it('recherche : matières autorisées filtrées AVANT le classement', async () => {
    const s = new RagSearch(sql, new FakeEmbedder(), { dense: 0.3, lexical: 0.05, calibrated: false });
    const onlyNet = await s.search('troisième forme normale clé primaire', [ids.get('net')!], 5);
    expect(onlyNet.hits.every((h) => h.subjectId === ids.get('net'))).toBe(true);
    expect(onlyNet.hits.some((h) => h.content.includes('forme normale'))).toBe(false);
    const bdRes = await s.search('troisième forme normale clé primaire', [ids.get('bd')!, ids.get('net')!], 5);
    expect(bdRes.mode).toBe('hybrid');
    expect(bdRes.hits[0]).toMatchObject({ documentTitle: 'normalisation', refLabel: 'p. 1', relevant: true });
    expect(bdRes.hits[0].dense).toBeGreaterThan(0.3);
    expect(bdRes.answerable).toBe(true);
    expect(await s.search('forme normale', [], 5)).toMatchObject({ hits: [], answerable: false });
  });

  it('PERF.2 — plusieurs matières d’un coup : même résultat que matière par matière, cache relu ou vidé quand les passages changent', async () => {
    const s = new RagSearch(sql, new FakeEmbedder(), { dense: 0.3, lexical: 0.05, calibrated: false });
    const both = [ids.get('bd')!, ids.get('net')!];
    const q = 'mémoire du routeur et configuration de démarrage';
    const together = await s.search(q, both, 5);
    // Référence : vecteurs de chaque matière comparés séparément (cache neuf), fusion des deux listes.
    const sep = [await new RagSearch(sql, new FakeEmbedder(), { dense: 0.3, lexical: 0.05, calibrated: false }).search(q, [both[0]], 30), await new RagSearch(sql, new FakeEmbedder(), { dense: 0.3, lexical: 0.05, calibrated: false }).search(q, [both[1]], 30)];
    const denseOf = new Map(sep.flatMap((r) => r.hits.map((h) => [h.chunkId, h.dense])));
    for (const h of together.hits) expect(h.dense).toBeCloseTo(denseOf.get(h.chunkId)!, 6);
    expect(together.hits[0]).toMatchObject({ subjectId: ids.get('net'), documentTitle: 'routeur', relevant: true });
    // Deuxième recherche : cache réutilisé, même classement.
    expect((await s.search(q, both, 5)).hits.map((h) => h.chunkId)).toEqual(together.hits.map((h) => h.chunkId));
    // Vecteurs retirés d'une matière : elle sort du cache et n'est plus comparée.
    await sql`update rag_chunks set embedding = null, embed_model = null where subject_id = ${ids.get('net')!}`;
    expect((await s.search(q, both, 5)).hits.some((h) => h.subjectId === ids.get('net') && h.dense !== null)).toBe(false);
    await embedPending(sql, ids.get('net')!, new FakeEmbedder(), 8);
    expect((await s.search(q, both, 5)).hits[0]).toMatchObject({ subjectId: ids.get('net'), relevant: true });
  });

  it('PERF.2 — cache disque des vecteurs : relu au redémarrage, invalidé quand l’index change ; préchargement partagé', async () => {
    const both = [ids.get('bd')!, ids.get('net')!];
    const q = 'mémoire du routeur et configuration de démarrage';
    const cacheDir = mkdtempSync(join(tmpdir(), 'rag-cache-'));
    // Compte les lectures des vecteurs en base (la requête qui lit la colonne embedding).
    let vectorReads = 0;
    const readSubjects: string[] = [];
    const counting = ((s: TemplateStringsArray, ...v: unknown[]) => {
      if (s.join('?').includes('id::text, embedding, owner_user_id')) { vectorReads += 1; readSubjects.push(...(v[0] as string[])); }
      return (sql as unknown as (s: TemplateStringsArray, ...v: unknown[]) => unknown)(s, ...v);
    }) as unknown as Sql;
    const make = () => new RagSearch(counting, new FakeEmbedder(), { dense: 0.3, lexical: 0.05, calibrated: false }, { cacheDir });
    try {
      const ref = await new RagSearch(sql, new FakeEmbedder(), { dense: 0.3, lexical: 0.05, calibrated: false }).search(q, both, 5);
      // 1. Premier démarrage : lecture en base, fichiers écrits.
      const first = await make().search(q, both, 5);
      expect(vectorReads).toBe(1);
      expect(readdirSync(cacheDir).filter((f) => f.endsWith('.bin'))).toHaveLength(2);
      // 2. « Redémarrage » (nouvelle instance) : vecteurs relus sur disque, aucune lecture en base, même résultat.
      const again = await make().search(q, both, 5);
      expect(vectorReads).toBe(1);
      expect(again.hits.map((h) => [h.chunkId, h.dense])).toEqual(ref.hits.map((h) => [h.chunkId, h.dense]));
      expect(first.hits.map((h) => h.chunkId)).toEqual(ref.hits.map((h) => h.chunkId));
      // 3. Index modifié (passages d'une matière retirés puis recalculés : nombre changé) : relu en base pour elle seule.
      await sql`update rag_chunks set embedding = null, embed_model = null where subject_id = ${ids.get('net')!}`;
      // Matière sans vecteur : écartée sans lecture ; l'autre est relue sur disque.
      expect((await make().search(q, both, 5)).hits.some((h) => h.subjectId === ids.get('net') && h.dense !== null)).toBe(false);
      expect(vectorReads).toBe(1);
      // Mêmes passages recalculés (même nombre, même date) : empreinte inchangée, vecteurs identiques, relus sur disque.
      await embedPending(sql, ids.get('net')!, new FakeEmbedder(), 8);
      expect((await make().search(q, both, 5)).hits[0]).toMatchObject({ subjectId: ids.get('net'), relevant: true });
      expect(vectorReads).toBe(1);
      // Document réingéré (modifié) : empreinte changée, la matière seule est relue en base et son fichier réécrit.
      writeFileSync(join(net, 'routeur.pdf'), makePdf([['Routeur', `${ROUTER} Elle se sauvegarde avec copy running-config startup-config.`]]));
      await ingestSubject(sql, { subjectId: ids.get('net')!, subjectName: 'net', root: net, embedder: new FakeEmbedder() });
      expect((await make().search(q, both, 5)).hits[0]).toMatchObject({ subjectId: ids.get('net'), relevant: true });
      expect(vectorReads).toBe(2);
      expect(readSubjects.slice(-1)).toEqual([ids.get('net')]);
      await make().search(q, both, 5);
      expect(vectorReads).toBe(2);
      // 4. Préchargement et question en même temps (cache disque vidé) : chaque matière lue une seule fois en base.
      rmSync(cacheDir, { recursive: true, force: true });
      readSubjects.length = 0;
      const s = make();
      const [pre] = await Promise.all([s.preload(), s.search(q, both, 5)]);
      expect(pre.subjects).toBeGreaterThanOrEqual(2);
      // Chaque matière lue une seule fois, même si la question est arrivée pendant le préchargement.
      expect(new Set(readSubjects).size).toBe(readSubjects.length);
      expect(readSubjects).toEqual(expect.arrayContaining(both));
      vectorReads = 4;
      // 5. Fichier abîmé : ignoré, relu en base (aucune erreur).
      for (const f of readdirSync(cacheDir)) writeFileSync(join(cacheDir, f), 'abîmé');
      expect((await make().search(q, both, 5)).hits[0]).toMatchObject({ subjectId: ids.get('net') });
      expect(vectorReads).toBe(5);
    } finally {
      rmSync(cacheDir, { recursive: true, force: true });
    }
  });

  it('mode hybride : la pertinence se décide sur le vecteur seul (le score texte ne suffit pas)', async () => {
    const strict = new RagSearch(sql, new FakeEmbedder(), { dense: 0.999, lexical: 0, calibrated: true });
    const r = await strict.search('troisième forme normale clé primaire', [ids.get('bd')!], 3);
    expect(r.mode).toBe('hybrid');
    expect(r.hits[0].lexical).toBeGreaterThan(0);
    expect(r.hits.every((h) => !h.relevant)).toBe(true);
    expect(r.answerable).toBe(false);
  });

  it('mode dégradé : embeddings en panne → recherche texte seule, signalée', async () => {
    const broken = new FakeEmbedder();
    broken.failAfter = 0;
    const r = await new RagSearch(sql, broken, { dense: 0.3, lexical: 0.05, calibrated: false }).search('jointure externe', [ids.get('bd')!], 3);
    expect(r).toMatchObject({ mode: 'lexical', degraded: expect.stringMatching(/panne simulée/) });
    expect(r.hits[0].refLabel).toBe('section « Jointures »');
    expect(r.hits[0].dense).toBeNull();
  });

  it('vecteurs d’un autre modèle : jamais comparés (texte seul)', async () => {
    const r = await new RagSearch(sql, new FakeEmbedder('autre:modele'), { dense: 0.3, lexical: 0.05, calibrated: false }).search('jointure externe', [ids.get('bd')!], 3);
    expect(r.mode).toBe('lexical');
    expect(r.degraded).toMatch(/aucun vecteur/);
  });

  it('fichier modifié : passages remplacés et vecteurs à recalculer ; fichier supprimé : passages supprimés', async () => {
    writeFileSync(join(bd, 'Cours', 'jointures.docx'), await makeDocx([{ h: 'Jointures' }, { p: `${JOIN} Exemple : clients et commandes.` }]));
    unlinkSync(join(bd, 'Cours', 'normalisation.pdf'));
    const r = await ingestSubject(sql, { subjectId: ids.get('bd')!, subjectName: 'bd', root: bd, embedder: new FakeEmbedder() });
    const byPath = new Map(r.documents.map((d) => [d.path, d]));
    expect(byPath.get('Cours/jointures.docx')?.action).toBe('updated');
    expect(byPath.get('Cours/normalisation.pdf')?.action).toBe('deleted');
    const rows = await sql<{ content: string; embed_model: string | null }[]>`select content, embed_model from rag_chunks where subject_id = ${ids.get('bd')!}`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ content: expect.stringContaining('clients et commandes'), embed_model: 'test:bow' });
    const s = new RagSearch(sql, new FakeEmbedder(), { dense: 0.3, lexical: 0.05, calibrated: false });
    expect((await s.search('troisième forme normale', [ids.get('bd')!], 5)).hits.some((h) => h.documentTitle === 'normalisation')).toBe(false);
  });
});
