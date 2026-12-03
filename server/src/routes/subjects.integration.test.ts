// PH2.2 / PH2.3 — matières, niveaux, inscriptions et cloisonnement enseignant sur Postgres réel.
// Ignoré sans DATABASE_URL. Session simulée (en-tête x-test-user lu par un faux Better Auth) : seules les
// lignes préfixées « test-ph2- » sont créées, et elles sont supprimées à la fin.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Auth } from '../auth/config.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';
import { subjectRoutes } from './subjects.js';
import { teacherRoutes } from './teacher.js';

const URL = process.env.DATABASE_URL;
const P = 'test-ph2-';
const describeDb = URL ? describe : describe.skip;

const USERS = {
  admin: { id: `${P}admin`, name: 'PH2 Admin', role: 'admin' },
  profA: { id: `${P}prof-a`, name: 'PH2 Prof A', role: 'teacher' },
  profB: { id: `${P}prof-b`, name: 'PH2 Prof B', role: 'teacher' },
  eleve1: { id: `${P}eleve-1`, name: 'PH2 Élève 1', role: 'student' },
  eleve2: { id: `${P}eleve-2`, name: 'PH2 Élève 2', role: 'student' },
  eleve3: { id: `${P}eleve-3`, name: 'PH2 Élève 3', role: 'student' },
} as const;
type Who = keyof typeof USERS;

/** Faux Better Auth : l'utilisateur est choisi par l'en-tête x-test-user (aucun en-tête = non connecté). */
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

/** Faux service KT : une compétence, maîtrise 0,3 (pas d'appel réseau). */
const fakeKt = () =>
  new KtClient('http://kt.invalid', 2000, async (url: string) => {
    if (url.endsWith('/api/meta')) {
      return new Response(JSON.stringify({ card: {}, skills: [{ id: '1', name: 'Algèbre', answers: 0, questions: 0, success: 0 }], examples: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ trace: [], mastery: { '1': 0.3 }, candidate: 0.5 }), { status: 200 });
  });

describeDb('PH2 : matières, inscriptions, cloisonnement enseignant (Postgres réel)', () => {
  let sql: Sql;
  let app: FastifyInstance;
  const as = (who: Who | null) => (who ? { 'x-test-user': who } : {});
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, who: Who | null, payload?: unknown) =>
    app.inject({ method, url, headers: as(who), payload: payload as Record<string, unknown> | undefined });
  let levelId = '';
  let subjectX = ''; // Prof A, élèves 1 et 3, suivie par le KT
  let subjectY = ''; // Prof B, élève 2, sans suivi KT
  let student1RowId = '';
  let student2RowId = '';

  const cleanup = async () => {
    await sql`delete from subjects where code like ${P + '%'}`;
    await sql`delete from academic_levels where code like ${'PH2%'}`;
    await sql`delete from students where pseudonym like ${'acct-' + P + '%'}`;
    await sql`delete from "user" where id like ${P + '%'}`;
    await sql`delete from skills where id like ${P + '%'}`;
  };

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    await cleanup();
    for (const u of Object.values(USERS)) {
      await sql`insert into "user" (id, name, email, "emailVerified", role) values (${u.id}, ${u.name}, ${u.id + '@example.test'}, true, ${u.role})`;
    }
    // Lignes students (activité) pour les élèves 1 et 2 ; l'élève 3 n'a encore rien fait.
    [{ id: student1RowId }] = await sql<{ id: string }[]>`insert into students (pseudonym, user_id) values (${'acct-' + USERS.eleve1.id}, ${USERS.eleve1.id}) returning id`;
    [{ id: student2RowId }] = await sql<{ id: string }[]>`insert into students (pseudonym, user_id) values (${'acct-' + USERS.eleve2.id}, ${USERS.eleve2.id}) returning id`;
    // Un cours du catalogue KT actif, pour tester la validation de kt_course_slug.
    await sql`insert into skills (id, name, course, catalog_version, course_slug) values (${P + 'skill'}, 'Compétence de test', 'test', 'gi-v1', ${P + 'cours'})`;

    const session = { auth: fakeAuth(), allowAnonymous: false };
    app = Fastify();
    await app.register(subjectRoutes({ session, sql, ktCatalog: 'gi-v1' }), { prefix: '/api' });
    await app.register(teacherRoutes({ session, sql, store: new PostgresHistoryStore(sql), client: fakeKt() }), { prefix: '/api' });
    await app.ready();
  });

  afterAll(async () => {
    if (!sql) return;
    try {
      await cleanup();
    } finally {
      await app?.close();
      await closeDb(sql);
    }
  });

  it('gardes de rôle : anonyme 401, enseignant 403 sur /admin, étudiant 403 sur /teacher', async () => {
    expect((await call('GET', '/api/admin/subjects', null)).statusCode).toBe(401);
    expect((await call('GET', '/api/admin/subjects', 'profA')).statusCode).toBe(403);
    expect((await call('POST', '/api/admin/levels', 'profA', { code: 'PH2X', name: 'x' })).statusCode).toBe(403);
    expect((await call('GET', '/api/teacher/subjects', 'eleve1')).statusCode).toBe(403);
    expect((await call('GET', '/api/teacher/students', 'eleve1')).statusCode).toBe(403);
    expect((await call('GET', '/api/me/subjects', null)).statusCode).toBe(401);
  });

  it('niveaux : création 201, doublon 409, code invalide 400, modification', async () => {
    const created = await call('POST', '/api/admin/levels', 'admin', { code: 'PH2L1', name: 'Niveau de test', sort_order: 5 });
    expect(created.statusCode).toBe(201);
    levelId = created.json().id;
    expect((await call('POST', '/api/admin/levels', 'admin', { code: 'PH2L1', name: 'Encore' })).statusCode).toBe(409);
    expect((await call('POST', '/api/admin/levels', 'admin', { code: 'pas de blanc', name: 'x' })).statusCode).toBe(400);
    const patched = await call('PATCH', `/api/admin/levels/${levelId}`, 'admin', { name: 'Niveau renommé' });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().name).toBe('Niveau renommé');
  });

  it('matières : création avec niveau et cours KT, validations', async () => {
    const x = await call('POST', '/api/admin/subjects', 'admin', { code: `${P}x`, name: 'Matière X', level_id: levelId, kt_course_slug: 'Python_programming' });
    // Python_programming n'existe que si le catalogue gi-v1 a été chargé (npm run db:seed) : on accepte les deux cas.
    if (x.statusCode === 400) {
      expect(x.json().error).toContain('cours KT inconnu');
      const retry = await call('POST', '/api/admin/subjects', 'admin', { code: `${P}x`, name: 'Matière X', level_id: levelId });
      expect(retry.statusCode).toBe(201);
      subjectX = retry.json().id;
      await sql`update subjects set kt_course_slug = 'Python_programming' where id = ${subjectX}`;
    } else {
      expect(x.statusCode).toBe(201);
      subjectX = x.json().id;
    }
    const y = await call('POST', '/api/admin/subjects', 'admin', { code: `${P}y`, name: 'Matière Y', kt_course_slug: `${P}cours` });
    expect(y.statusCode).toBe(201);
    expect(y.json()).toMatchObject({ name: 'Matière Y', level: null, ktCourse: `${P}cours`, archived: false });
    subjectY = y.json().id;
    await sql`update subjects set kt_course_slug = null where id = ${subjectY}`; // Y : sans suivi KT

    expect((await call('POST', '/api/admin/subjects', 'admin', { code: `${P}x`, name: 'Doublon' })).statusCode).toBe(409);
    expect((await call('POST', '/api/admin/subjects', 'admin', { code: 'Majuscules Interdites', name: 'x' })).statusCode).toBe(400);
    expect((await call('POST', '/api/admin/subjects', 'admin', { code: `${P}z`, name: 'Z', kt_course_slug: 'cours-inexistant' })).statusCode).toBe(400);
    expect((await call('POST', '/api/admin/subjects', 'admin', { code: `${P}z`, name: 'Z', level_id: '00000000-0000-0000-0000-000000000000' })).statusCode).toBe(400);
    // Un niveau utilisé ne se supprime pas.
    expect((await call('DELETE', `/api/admin/levels/${levelId}`, 'admin')).statusCode).toBe(409);
  });

  it('inscriptions : création 201, doublon 200, admin refusé, compte inconnu 404', async () => {
    const add = (s: string, who: Who) => call('POST', `/api/admin/subjects/${s}/enrollments`, 'admin', { user_id: USERS[who].id });
    expect((await add(subjectX, 'profA')).statusCode).toBe(201);
    expect((await add(subjectX, 'eleve1')).statusCode).toBe(201);
    expect((await add(subjectX, 'eleve3')).statusCode).toBe(201);
    expect((await add(subjectY, 'profB')).statusCode).toBe(201);
    expect((await add(subjectY, 'eleve2')).statusCode).toBe(201);
    const again = await add(subjectX, 'eleve1');
    expect(again.statusCode).toBe(200);
    expect(again.json().created).toBe(false);
    expect((await add(subjectX, 'admin')).statusCode).toBe(400);
    expect((await call('POST', `/api/admin/subjects/${subjectX}/enrollments`, 'admin', { user_id: `${P}inconnu` })).statusCode).toBe(404);

    const list = await call('GET', `/api/admin/subjects/${subjectX}/enrollments`, 'admin');
    expect(list.statusCode).toBe(200);
    expect(list.json().enrollments.map((e: { name: string }) => e.name)).toEqual(['PH2 Prof A', 'PH2 Élève 1', 'PH2 Élève 3']);
    const subjects = await call('GET', '/api/admin/subjects', 'admin');
    expect(subjects.json().find((s: { id: string }) => s.id === subjectX)).toMatchObject({ teachers: 1, students: 2 });
  });

  it('cloisonnement : Prof A ne voit que les élèves de sa matière, jamais ceux de Prof B', async () => {
    const res = await call('GET', '/api/teacher/students', 'profA');
    expect(res.statusCode).toBe(200);
    const rows = res.json() as Array<{ id: string | null; name: string; subjects: string[]; kt: boolean; gaps: unknown; answers: number }>;
    expect(rows.map((r) => r.name).sort()).toEqual(['PH2 Élève 1', 'PH2 Élève 3']);
    const e1 = rows.find((r) => r.name === 'PH2 Élève 1')!;
    expect(e1).toMatchObject({ id: student1RowId, subjects: ['Matière X'], kt: true });
    // Élève 3 : inscrit mais aucune activité → listé, sans identifiant de profil.
    expect(rows.find((r) => r.name === 'PH2 Élève 3')).toMatchObject({ id: null, answers: 0, gaps: null });

    const b = (await call('GET', '/api/teacher/students', 'profB')).json() as Array<{ name: string; kt: boolean; gaps: unknown }>;
    expect(b.map((r) => r.name)).toEqual(['PH2 Élève 2']);
    // Matière Y sans suivi KT : pas de lacunes affichées.
    expect(b[0]).toMatchObject({ kt: false, gaps: null });
  });

  it('cloisonnement : détail et filtre hors périmètre → 404', async () => {
    expect((await call('GET', `/api/teacher/students/${student2RowId}/profile`, 'profA')).statusCode).toBe(404);
    expect((await call('GET', `/api/teacher/students?subject=${subjectY}`, 'profA')).statusCode).toBe(404);
    const own = await call('GET', `/api/teacher/students/${student1RowId}/profile`, 'profA');
    expect(own.statusCode).toBe(200);
    expect(own.json()).toMatchObject({ student: { name: 'PH2 Élève 1' }, kt: true });
    const noKt = await call('GET', `/api/teacher/students/${student2RowId}/profile`, 'profB');
    expect(noKt.statusCode).toBe(200);
    expect(noKt.json()).toMatchObject({ profile: null, kt: false });
    const filtered = await call('GET', `/api/teacher/students?subject=${subjectX}`, 'profA');
    expect(filtered.statusCode).toBe(200);
    expect(filtered.json()).toHaveLength(2);
  });

  it('administrateur : voit tous les étudiants, peut filtrer par matière', async () => {
    const all = (await call('GET', '/api/teacher/students', 'admin')).json() as Array<{ name: string }>;
    const names = all.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['PH2 Élève 1', 'PH2 Élève 2']));
    const y = (await call('GET', `/api/teacher/students?subject=${subjectY}`, 'admin')).json() as Array<{ name: string }>;
    expect(y.map((r) => r.name)).toEqual(['PH2 Élève 2']);
    expect((await call('GET', `/api/teacher/students/${student2RowId}/profile`, 'admin')).statusCode).toBe(200);
  });

  it('mes matières : étudiant et enseignant ne voient que les leurs', async () => {
    const me = (await call('GET', '/api/me/subjects', 'eleve2')).json() as Array<{ name: string }>;
    expect(me.map((s) => s.name)).toEqual(['Matière Y']);
    const t = (await call('GET', '/api/teacher/subjects', 'profA')).json() as Array<{ name: string }>;
    expect(t.map((s) => s.name)).toEqual(['Matière X']);
  });

  it('archivage : la matière disparaît des vues enseignant et étudiant, plus d’inscription possible', async () => {
    const arch = await call('PATCH', `/api/admin/subjects/${subjectX}`, 'admin', { archived: true });
    expect(arch.statusCode).toBe(200);
    expect(arch.json().archived).toBe(true);
    expect((await call('GET', '/api/teacher/students', 'profA')).json()).toEqual([]);
    expect((await call('GET', '/api/me/subjects', 'eleve1')).json()).toEqual([]);
    expect((await call('POST', `/api/admin/subjects/${subjectX}/enrollments`, 'admin', { user_id: USERS.eleve2.id })).statusCode).toBe(409);
    const hidden = (await call('GET', '/api/admin/subjects', 'admin')).json() as Array<{ id: string }>;
    expect(hidden.map((s) => s.id)).not.toContain(subjectX);
    const shown = (await call('GET', '/api/admin/subjects?include_archived=1', 'admin')).json() as Array<{ id: string }>;
    expect(shown.map((s) => s.id)).toContain(subjectX);
    expect((await call('PATCH', `/api/admin/subjects/${subjectX}`, 'admin', { archived: false })).json().archived).toBe(false);
  });

  it('désinscription : 200 puis 404', async () => {
    const url = `/api/admin/subjects/${subjectY}/enrollments/${USERS.eleve2.id}`;
    expect((await call('DELETE', url, 'admin')).statusCode).toBe(200);
    expect((await call('DELETE', url, 'admin')).statusCode).toBe(404);
    expect((await call('GET', '/api/teacher/students', 'profB')).json()).toEqual([]);
  });
});
