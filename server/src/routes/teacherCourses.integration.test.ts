// RAG.2 — cours déposés par un enseignant, sur Postgres réel (extraction PDF/DOCX réelle, vecteurs factices) :
// dépôt, rapport (pages vides), reprise sans doublon, refus des formats et des fichiers illisibles, accès par matière,
// recherche du tuteur, coexistence avec rag:ingest, suppression. Ignoré sans DATABASE_URL. Lignes « test-cours- ».
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { teacherCourseRoutes } from './teacherCourses.js';
import { EmbedQueue, safeFileName } from '../rag/uploads.js';
import { normalize, type Embedder } from '../rag/embed.js';
import { RagSearch } from '../rag/search.js';
import { ingestSubject } from '../rag/ingest.js';
import { makeDocx, makePdf, makeScannedPdf } from '../rag/testFixtures.js';
import { TesseractOcr } from '../rag/ocr.js';

const URL = process.env.DATABASE_URL;
const P = 'test-cours-';
const describeDb = URL ? describe : describe.skip;
const USERS = {
  prof: { id: `${P}prof`, role: 'teacher', name: 'Prof Cours' },
  autreProf: { id: `${P}prof2`, role: 'teacher', name: 'Autre Prof' },
  eleve: { id: `${P}eleve`, role: 'student', name: 'Élève' },
} as const;
type Who = keyof typeof USERS;

function fakeAuth(): Auth {
  return {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const who = headers.get('x-test-user') as Who | null;
        if (!who || !USERS[who]) return null;
        const u = USERS[who];
        return { user: { id: u.id, name: u.name, email: `${u.id}@example.test`, role: u.role, banned: false }, session: { id: who } };
      },
    },
  } as unknown as Auth;
}
const bagOfWords = (t: string) => {
  const v = new Array(64).fill(0);
  for (const w of t.toLowerCase().split(/\W+/).filter(Boolean)) { let h = 0; for (const c of w) h = (h * 31 + c.charCodeAt(0)) >>> 0; v[h % 64] += 1; }
  return normalize(v);
};
class FakeEmbedder implements Embedder {
  readonly model = 'test:bow';
  async embed(texts: string[]) { return texts.map(bagOfWords); }
}

/** Corps multipart minimal (un fichier). */
function multipart(filename: string, data: Buffer): { payload: Buffer; headers: Record<string, string> } {
  const b = '----nexora' + Math.random().toString(16).slice(2);
  const head = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`);
  return { payload: Buffer.concat([head, data, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { 'content-type': `multipart/form-data; boundary=${b}` } };
}

const NORMAL = 'Une relation est en troisieme forme normale si elle est en deuxieme forme normale et si aucun attribut non cle ne depend transitivement de la cle primaire.';

describeDb('RAG.2 : cours déposés par les enseignants (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  let small: FastifyInstance;
  let subject = '';
  let otherSubject = '';
  let docId = '';
  const dir = mkdtempSync(join(tmpdir(), 'nexora-depots-'));
  let embeds: EmbedQueue;
  const send = (target: FastifyInstance, who: Who, filename: string, data: Buffer, subj = subject) => {
    const m = multipart(filename, data);
    return target.inject({ method: 'POST', url: `/api/teacher/courses?subject=${subj}`, headers: { ...m.headers, 'x-test-user': who }, payload: m.payload });
  };
  const call = (method: 'GET' | 'DELETE', url: string, who: Who) => app.inject({ method, url, headers: { 'x-test-user': who } });

  const cleanup = async () => {
    await sql`delete from rag_documents where subject_id in (select id from subjects where code like ${P + '%'})`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.name}, ${u.id + '@example.test'}, true, ${u.role})`;
    [{ id: subject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'bd'}, 'Bases de données (test)') returning id`;
    [{ id: otherSubject }] = await sql<{ id: string }[]>`insert into subjects (code, name) values (${P + 'autre'}, 'Autre (test)') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.prof.id}, ${subject}), (${USERS.eleve.id}, ${subject}), (${USERS.autreProf.id}, ${otherSubject})`;
    const session = { auth: fakeAuth(), allowAnonymous: false };
    embeds = new EmbedQueue(sql, new FakeEmbedder());
    app = Fastify();
    await app.register(teacherCourseRoutes({ session, sql, uploadDir: dir, maxMb: 20, embeds }), { prefix: '/api' });
    await app.ready();
    small = Fastify();
    await small.register(teacherCourseRoutes({ session, sql, uploadDir: dir, maxMb: 1, embeds }), { prefix: '/api' });
    await small.ready();
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await small?.close(); await closeDb(sql); }
  });

  it('nom de fichier sûr : pas de chemin, extension contrôlée', () => {
    expect(safeFileName('../../etc/Chap 4 – Normalisation.PDF')).toBe('Chap 4 _ Normalisation.pdf');
    expect(safeFileName('C:\\cours\\td1.docx')).toBe('td1.docx');
    expect(safeFileName('notes.txt')).toBeNull();
    expect(safeFileName('tp1.py')).toBe('tp1.py');
    expect(safeFileName('.pdf')).toBeNull();
  });

  it('dépôt d’un PDF : rapport (page vide signalée), passages, vecteurs calculés en arrière-plan', async () => {
    const pdf = makePdf([['Normalisation', NORMAL], []]);
    const r = await send(app, 'prof', 'Chap4 Normalisation.pdf', pdf);
    expect(r.statusCode).toBe(201);
    expect(r.json().report).toMatchObject({ path: 'depot/Chap4 Normalisation.pdf', action: 'new', status: 'partial', units: 2, empty: ['p. 2'] });
    expect(r.json().report.chunks).toBeGreaterThan(0);
    await embeds.idle();
    const list = (await call('GET', `/api/teacher/courses?subject=${subject}`, 'prof')).json();
    expect(list.documents).toHaveLength(1);
    expect(list.documents[0]).toMatchObject({ origin: 'upload', uploader: 'Prof Cours', status: 'partial', emptyUnits: ['p. 2'], pendingEmbeddings: 0, kind: 'pdf' });
    docId = list.documents[0].id;
    expect(readdirSync(join(dir, `${P}bd`))).toContain('Chap4 Normalisation.pdf');
  });

  it('même fichier redéposé : inchangé, aucun doublon', async () => {
    const r = await send(app, 'prof', 'Chap4 Normalisation.pdf', makePdf([['Normalisation', NORMAL], []]));
    expect(r.statusCode).toBe(200);
    expect(r.json().report.action).toBe('unchanged');
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_documents where subject_id = ${subject}`;
    expect(n).toBe(1);
  });

  it('la recherche du tuteur trouve le passage déposé, dans la matière seulement', async () => {
    const search = new RagSearch(sql, new FakeEmbedder(), { dense: 0.1, lexical: 0.01, calibrated: false });
    const r = await search.search('troisieme forme normale', [subject], 4);
    expect(r.hits[0]?.documentTitle).toBe('Chap4 Normalisation');
    expect((await search.search('troisieme forme normale', [otherSubject], 4)).hits).toHaveLength(0);
  });

  it('refus : format non pris en charge, fichier illisible (rien d’indexé ni gardé), trop volumineux', async () => {
    const txt = await send(app, 'prof', 'notes.txt', Buffer.from('bonjour'));
    expect(txt.statusCode).toBe(400);
    expect(txt.json().code).toBe('UNSUPPORTED_FORMAT');
    const bad = await send(app, 'prof', 'casse.pdf', Buffer.from('ceci n’est pas un PDF'));
    expect(bad.statusCode).toBe(422);
    expect(bad.json().code).toBe('EXTRACTION_FAILED');
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_documents where subject_id = ${subject}`;
    expect(n).toBe(1);
    expect(existsSync(join(dir, `${P}bd`, 'casse.pdf'))).toBe(false);
    const big = await send(small, 'prof', 'gros.pdf', Buffer.alloc(1.5 * 1024 * 1024, 65));
    expect(big.statusCode).toBe(413);
  });

  it('accès : enseignant d’une autre matière 404, étudiant 403', async () => {
    expect((await send(app, 'autreProf', 'x.pdf', makePdf([['x']]))).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/courses?subject=${subject}`, 'autreProf')).statusCode).toBe(404);
    expect((await call('DELETE', `/api/teacher/courses/${docId}`, 'autreProf')).statusCode).toBe(404);
    expect((await send(app, 'eleve', 'x.pdf', makePdf([['x']]))).statusCode).toBe(403);
  });

  it('rag:ingest sur le dossier de la matière ne supprime pas un cours déposé ; un document du dossier ne se supprime pas ici', async () => {
    const root = mkdtempSync(join(tmpdir(), 'nexora-dossier-'));
    mkdirSync(join(root, 'td'), { recursive: true });
    writeFileSync(join(root, 'td', 'TD1.docx'), await makeDocx([{ h: 'Jointures' }, { p: 'La jointure relie deux tables sur une colonne commune.' }]));
    await ingestSubject(sql, { subjectId: subject, subjectName: 'test', root, embedder: null });
    let docs = (await call('GET', `/api/teacher/courses?subject=${subject}`, 'prof')).json().documents as Array<{ id: string; origin: string; path: string }>;
    expect(docs.map((d) => [d.origin, d.path]).sort()).toEqual([['folder', 'td/TD1.docx'], ['upload', 'depot/Chap4 Normalisation.pdf']]);
    // Dossier vidé puis réindexé : seul le document du dossier disparaît.
    rmSync(join(root, 'td'), { recursive: true });
    await ingestSubject(sql, { subjectId: subject, subjectName: 'test', root, embedder: null });
    docs = (await call('GET', `/api/teacher/courses?subject=${subject}`, 'prof')).json().documents;
    expect(docs.map((d) => d.origin)).toEqual(['upload']);
    rmSync(root, { recursive: true, force: true });
    // Document du dossier : refus de suppression depuis le site.
    writeFileSync(join(dir, 'TD2.docx'), await makeDocx([{ p: 'Texte.' }]));
    const folderRoot = mkdtempSync(join(tmpdir(), 'nexora-dossier2-'));
    writeFileSync(join(folderRoot, 'TD2.docx'), await makeDocx([{ p: 'Texte du TD2 sur les vues.' }]));
    await ingestSubject(sql, { subjectId: subject, subjectName: 'test', root: folderRoot, embedder: null });
    const folderDoc = ((await call('GET', `/api/teacher/courses?subject=${subject}`, 'prof')).json().documents as Array<{ id: string; origin: string }>).find((d) => d.origin === 'folder')!;
    const del = await call('DELETE', `/api/teacher/courses/${folderDoc.id}`, 'prof');
    expect(del.statusCode).toBe(409);
    expect(del.json().code).toBe('FOLDER_DOCUMENT');
    rmSync(folderRoot, { recursive: true, force: true });
  });

  it('suppression d’un dépôt : document, passages et copie supprimés', async () => {
    const r = await call('DELETE', `/api/teacher/courses/${docId}`, 'prof');
    expect(r.statusCode).toBe(200);
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_chunks where document_id = ${docId}`;
    expect(n).toBe(0);
    expect(existsSync(join(dir, `${P}bd`, 'Chap4 Normalisation.pdf'))).toBe(false);
  });

  it('RAG.3 — dépôt d’un fichier de code : passages par bloc, référence « l. a–b », trouvé par la recherche', async () => {
    const pad = (n: number) => Array.from({ length: n }, (_, i) => `    total_${i} = total_${i} + notes[${i}]  # cumul des notes`).join('\n');
    const code = ['# TP listes', 'def moyenne_ponderee(notes, coefficients):', '    """Moyenne pondérée des notes."""', pad(18), '', 'def ecart_type(valeurs):', pad(18)].join('\n');
    const r = await send(app, 'prof', 'tp_listes.py', Buffer.from(code, 'utf-8'));
    expect(r.statusCode).toBe(201);
    expect(r.json().report).toMatchObject({ status: 'indexed', units: 2, chunks: 2 });
    const rows = await sql<{ ref_kind: string; ref_label: string; heading: string }[]>`
      select c.ref_kind, c.ref_label, c.heading from rag_chunks c join rag_documents d on d.id = c.document_id
      where d.subject_id = ${subject} and d.kind = 'code' order by c.ordinal`;
    expect(rows.map((x) => [x.ref_kind, x.heading])).toEqual([['lines', 'moyenne_ponderee'], ['lines', 'ecart_type']]);
    expect(rows[0].ref_label).toMatch(/^l\. 1–\d+$/);
    const search = new RagSearch(sql, new FakeEmbedder(), { dense: 0.1, lexical: 0.01, calibrated: false });
    const hit = (await search.search('moyenne ponderee des notes', [subject], 4)).hits.find((h) => h.documentTitle === 'tp_listes');
    expect(hit?.refLabel).toBe(rows[0].ref_label);
    expect(safeFileName('requetes.SQL')).toBe('requetes.sql');
  });

  it('RAG.3 — dépôt d’un PDF scanné avec OCR : passages marqués OCR, pages et confiance listées, trouvés par la recherche', async () => {
    const ocr = new TesseractOcr(70, 40);
    const ocrApp = Fastify();
    await ocrApp.register(teacherCourseRoutes({ session: { auth: fakeAuth(), allowAnonymous: false }, sql, uploadDir: dir, maxMb: 20, embeds, ocr }), { prefix: '/api' });
    await ocrApp.ready();
    try {
      const pdf = await makeScannedPdf([['La jointure produit une relation qui contient', 'les tuples des deux relations qui vérifient', 'la condition de rapprochement.']]);
      const r = await send(ocrApp, 'prof', 'Jointure scannee.pdf', pdf);
      expect(r.statusCode).toBe(201);
      expect(r.json().report).toMatchObject({ status: 'indexed', empty: [], ocr: [expect.objectContaining({ label: 'p. 1', kept: true })] });
      const [c] = await sql<{ ocr: boolean; content: string }[]>`
        select c.ocr, c.content from rag_chunks c join rag_documents d on d.id = c.document_id where d.subject_id = ${subject} and d.title = 'Jointure scannee'`;
      expect(c.ocr).toBe(true);
      expect(c.content.toLowerCase()).toContain('jointure');
      const list = (await call('GET', `/api/teacher/courses?subject=${subject}`, 'prof')).json();
      const doc = list.documents.find((d: { title: string }) => d.title === 'Jointure scannee');
      expect(doc.ocrUnits).toEqual([{ ref: 'p. 1', confidence: expect.any(Number) }]);
      const search = new RagSearch(sql, new FakeEmbedder(), { dense: 0.1, lexical: 0.01, calibrated: false });
      const hit = (await search.search('jointure condition de rapprochement', [subject], 4)).hits.find((h) => h.documentTitle === 'Jointure scannee');
      expect(hit?.ocr).toBe(true);
    } finally { await ocrApp.close(); await ocr.close(); }
  }, 120_000);
});
