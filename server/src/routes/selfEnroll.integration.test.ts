// NIVEAU — choix du niveau par l'étudiant et inscriptions automatiques (Postgres réel). Ignoré sans DATABASE_URL.
// Lignes « test-lvl- », supprimées à la fin. Les six niveaux du cycle ingénieur viennent de la migration 019.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { makeAccountLinker } from '../auth/link.js';
import { subjectRoutes } from './subjects.js';

const URL = process.env.DATABASE_URL;
const P = 'test-lvl-';
const describeDb = URL ? describe : describe.skip;
const USERS = {
  eleve: { id: `${P}eleve`, role: 'student' },
  prof: { id: `${P}prof`, role: 'teacher' },
  admin: { id: `${P}admin`, role: 'admin' },
} as const;
type Who = keyof typeof USERS;

function fakeAuth(): Auth {
  return {
    api: {
      getSession: async ({ headers }: { headers: Headers }) => {
        const who = headers.get('x-test-user') as Who | null;
        if (!who || !USERS[who]) return null;
        const u = USERS[who];
        return { user: { id: u.id, name: `Nom ${who}`, email: `${u.id}@example.test`, role: u.role, banned: false }, session: { id: who } };
      },
    },
  } as unknown as Auth;
}

describeDb('NIVEAU : choix du niveau et inscriptions automatiques (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  const lvl: Record<string, string> = {};
  const sub: Record<string, string> = {};
  let noYearLevel = '';
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, who: Who | null, payload?: unknown) =>
    app.inject({ method, url, headers: who ? { 'x-test-user': who } : {}, payload: payload as Record<string, unknown> | undefined });
  const enrolled = async () => (await sql<{ code: string; origin: string }[]>`
    select s.code, e.origin from enrollments e join subjects s on s.id = e.subject_id
    where e.user_id = ${USERS.eleve.id} order by s.code`).map((r) => `${r.code.slice(P.length)}:${r.origin}`);

  const cleanup = async () => {
    await sql`delete from audit_log where actor_id like ${P + '%'}`;
    await sql`delete from student_levels where user_id like ${P + '%'}`;
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from academic_levels where code like ${P + '%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${'Nom ' + u.id}, ${u.id + '@example.test'}, true, ${u.role})`;
    for (const r of await sql<{ id: string; year: number; semester: string }[]>`select id, year, semester from academic_levels where year is not null`) lvl[`${r.year}${r.semester}`] = r.id;
    [{ id: noYearLevel }] = await sql<{ id: string }[]>`insert into academic_levels (code, name) values (${P + 'libre'}, 'Niveau sans année') returning id`;
    const mk = async (k: string, level: string | null) => {
      const [r] = await sql<{ id: string }[]>`insert into subjects (code, name, level_id) values (${P + k}, ${'Matière ' + k}, ${level}::uuid) returning id`;
      sub[k] = r.id;
    };
    await mk('a', lvl['2S1']);
    await mk('b', lvl['2S1']);
    await mk('c', lvl['2S2']);
    await mk('d', null);
    await mk('e', null);
    await sql`insert into enrollments (user_id, subject_id) values (${USERS.eleve.id}, ${sub.d})`; // faite par l'administrateur
    const session = { auth: fakeAuth(), allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    app = Fastify();
    await app.register(subjectRoutes({ session, sql, ktCatalog: 'gi-v1' }), { prefix: '/api' });
    await app.ready();
  });
  afterAll(async () => {
    if (!sql) return;
    try { await cleanup(); } finally { await app?.close(); await closeDb(sql); }
  });

  it('six niveaux proposés (années 1 à 3, S1 et S2), avec leurs matières ; aucun niveau choisi au départ', async () => {
    const r = await call('GET', '/api/me/level', 'eleve');
    expect(r.statusCode).toBe(200);
    const body = r.json() as { current: unknown; options: Array<{ id: string; year: number; semester: string; subjects: Array<{ name: string }> }> };
    expect(body.current).toBeNull();
    expect(body.options.map((o) => `${o.year}${o.semester}`)).toEqual(['1S1', '1S2', '2S1', '2S2', '3S1', '3S2']);
    const y2s1 = body.options.find((o) => o.id === lvl['2S1'])!;
    expect(y2s1.subjects.map((s) => s.name)).toEqual(expect.arrayContaining(['Matière a', 'Matière b']));
    expect(body.options.some((o) => o.id === noYearLevel)).toBe(false);
  });

  it('réservé à l’étudiant : enseignant et administrateur 403, anonyme 401', async () => {
    expect((await call('GET', '/api/me/level', 'prof')).statusCode).toBe(403);
    expect((await call('POST', '/api/me/level', 'prof', { level_id: lvl['2S1'] })).statusCode).toBe(403);
    expect((await call('POST', '/api/me/level', 'admin', { level_id: lvl['2S1'] })).statusCode).toBe(403);
    expect((await call('GET', '/api/me/level', null)).statusCode).toBe(401);
  });

  it('niveau sans année ni semestre, ou inconnu : 404, rien ne change', async () => {
    expect((await call('POST', '/api/me/level', 'eleve', { level_id: noYearLevel })).statusCode).toBe(404);
    expect((await call('POST', '/api/me/level', 'eleve', { level_id: '00000000-0000-0000-0000-000000000000' })).statusCode).toBe(404);
    expect(await enrolled()).toEqual(['d:admin']);
  });

  it('choix : inscrit aux matières de SON semestre seulement ; l’inscription de l’administrateur reste', async () => {
    const r = await call('POST', '/api/me/level', 'eleve', { level_id: lvl['2S1'] });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ added: ['Matière a', 'Matière b'], removed: [], kept: ['Matière d'] });
    expect(await enrolled()).toEqual(['a:self', 'b:self', 'd:admin']);
    expect((await call('GET', '/api/me/level', 'eleve')).json().current).toMatchObject({ id: lvl['2S1'], year: 2, semester: 'S1' });
    // Même choix une seconde fois : rien n'est ajouté ni retiré.
    expect((await call('POST', '/api/me/level', 'eleve', { level_id: lvl['2S1'] })).json()).toMatchObject({ added: [], removed: [] });
  });

  it('changement : anciennes inscriptions automatiques retirées, nouvelles ajoutées ; l’administrateur jamais défait', async () => {
    await sql`update enrollments set origin = 'admin' where user_id = ${USERS.eleve.id} and subject_id = ${sub.b}`; // b confirmée par l'admin
    const r = await call('POST', '/api/me/level', 'eleve', { level_id: lvl['2S2'] });
    expect(r.json()).toMatchObject({ added: ['Matière c'], removed: ['Matière a'], kept: ['Matière b', 'Matière d'] });
    expect(await enrolled()).toEqual(['b:admin', 'c:self', 'd:admin']);
  });

  it('l’administrateur place une matière dans le niveau : étudiants inscrits ; archivée ou déplacée : retirés', async () => {
    expect((await call('PATCH', `/api/admin/subjects/${sub.e}`, 'admin', { level_id: lvl['2S2'] })).statusCode).toBe(200);
    expect(await enrolled()).toEqual(['b:admin', 'c:self', 'd:admin', 'e:self']);
    expect((await call('PATCH', `/api/admin/subjects/${sub.e}`, 'admin', { archived: true })).statusCode).toBe(200);
    expect(await enrolled()).toEqual(['b:admin', 'c:self', 'd:admin']);
    expect((await call('PATCH', `/api/admin/subjects/${sub.e}`, 'admin', { archived: false })).statusCode).toBe(200);
    expect(await enrolled()).toEqual(['b:admin', 'c:self', 'd:admin', 'e:self']);
    expect((await call('PATCH', `/api/admin/subjects/${sub.c}`, 'admin', { level_id: lvl['3S1'] })).statusCode).toBe(200);
    expect(await enrolled()).toEqual(['b:admin', 'd:admin', 'e:self']);
  });

  it('chaque choix est journalisé (niveau, matières ajoutées et retirées)', async () => {
    const rows = await sql<{ action: string; details: { level: string; added: string[]; removed: string[] } }[]>`
      select action, details from audit_log where actor_id = ${USERS.eleve.id} order by id`;
    expect(rows.map((r) => r.action)).toEqual(['level.choose', 'level.choose', 'level.choose']);
    expect(rows[2].details).toMatchObject({ added: ['Matière c'], removed: ['Matière a'] });
  });
});
