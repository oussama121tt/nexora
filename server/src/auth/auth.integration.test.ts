// AUTH.1 — intégration Postgres + Better Auth réel. Ignorée sans DATABASE_URL et BETTER_AUTH_SECRET.
// Ne supprime que les comptes et codes créés par ces tests (e-mails « test-auth1- », codes créés ici).
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { buildAuth, createAuthPool, type Auth } from './config.js';
import { createOrPromoteAdmin } from './accounts.js';
import { claimInvite } from './invitesRepo.js';
import { hashInviteCode, newInviteCode } from './invites.js';
import { makeAccountLinker } from './link.js';
import { authMountPlugin, registerPlugin } from '../routes/authRoutes.js';
import { meRoutes } from '../routes/me.js';
import { teacherRoutes } from '../routes/teacher.js';
import { adminRoutes } from '../routes/admin.js';
import { openDb, closeDb, type Sql } from '../db/pool.js';
import { migrate } from '../db/migrate.js';
import { PostgresHistoryStore } from '../kt/pgHistoryStore.js';
import { KtClient } from '../kt/ktClient.js';

// Le hachage des mots de passe (scrypt) est lent : délai par test relevé pour ce fichier seulement.
vi.setConfig({ testTimeout: 60000 });

const URL = process.env.DATABASE_URL;
const SECRET = process.env.BETTER_AUTH_SECRET;
const PREFIX = 'test-auth1-';
const PASSWORD = 'test-auth1-motdepasse';
const enabled = Boolean(URL && SECRET);
const describeDb = enabled ? describe : describe.skip;
const email = (tag: string) => `${PREFIX}${tag}-${randomUUID().slice(0, 8)}@example.test`;

/** Faux service KT : métadonnées et état, sans réseau. */
const fakeKt = () =>
  new KtClient('http://kt.invalid', 2000, async (url: string) => {
    if (url.endsWith('/api/meta')) {
      return new Response(JSON.stringify({ card: {}, skills: [{ id: '1', name: 'Algèbre', answers: 0, questions: 0, success: 0 }], examples: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ trace: [], mastery: { '1': 0.3 }, candidate: 0.5 }), { status: 200 });
  });

/** Cookies de session obtenus par une vraie connexion Better Auth. */
async function login(auth: Auth, mail: string): Promise<string> {
  const res = await auth.api.signInEmail({ body: { email: mail, password: PASSWORD }, asResponse: true });
  if (!res.ok) throw new Error(`connexion de test refusée (${res.status})`);
  return res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
}

describeDb('AUTH.1 : comptes, rôles et codes professeur (Postgres réel)', () => {
  let sql: Sql;
  let pool: ReturnType<typeof createAuthPool>;
  let auth: Auth;
  let app: FastifyInstance;
  const createdInviteIds: string[] = [];
  const studentMail = email('etudiant');
  const teacherMail = email('prof');
  const adminMail = email('admin');
  const otherMail = email('autre');
  let studentCookie = '';
  let adminCookie = '';
  let teacherCookie = '';
  let studentId = '';

  beforeAll(async () => {
    sql = openDb(URL!);
    await migrate(sql);
    pool = createAuthPool(URL!);
    auth = buildAuth(pool, { secret: SECRET!, production: false });
    const store = new PostgresHistoryStore(sql);
    const client = fakeKt();
    const session = { auth, allowAnonymous: false, linkAccount: makeAccountLinker(sql) };
    app = Fastify();
    await app.register(authMountPlugin(auth), { prefix: '/api' });
    await app.register(registerPlugin({ auth, sql }), { prefix: '/api' });
    await app.register(meRoutes({ session, store, client }), { prefix: '/api' });
    await app.register(teacherRoutes({ session, sql, store, client }), { prefix: '/api' });
    await app.register(adminRoutes({ session, sql }), { prefix: '/api' });
    await app.ready();
  });

  afterAll(async () => {
    if (!sql) return;
    try {
      const users = await sql<{ id: string }[]>`select id from "user" where email like ${PREFIX + '%'}`;
      const ids = users.map((u) => u.id);
      if (ids.length) {
        await sql`delete from students where user_id = any(${sql.array(ids, 25)})`;
        await sql`delete from "user" where id = any(${sql.array(ids, 25)})`;
      }
      await sql`delete from subjects where code like ${PREFIX + '%'}`;
      if (createdInviteIds.length) {
        await sql`delete from teacher_invites where id = any(${sql.array(createdInviteIds, 2950)})`;
      }
    } finally {
      await app?.close();
      await pool?.end().catch(() => undefined);
      await closeDb(sql);
    }
  });

  it('inscription étudiant : 201, rôle student (jamais admin)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/register', payload: { name: 'Étudiant Test', email: studentMail, password: PASSWORD } });
    expect(res.statusCode).toBe(201);
    expect(res.json().user.role).toBe('student');
    const [row] = await sql<{ role: string }[]>`select role from "user" where email = ${studentMail}`;
    expect(row.role).toBe('student');
    studentCookie = await login(auth, studentMail);
    const [u] = await sql<{ id: string }[]>`select id from "user" where email = ${studentMail}`;
    studentId = u.id;
  });

  it('connexion puis GET /api/me : 200 avec le rôle ; sans connexion : 401', async () => {
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: studentCookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ role: 'student', email: studentMail });
    const anon = await app.inject({ method: 'GET', url: '/api/me' });
    expect(anon.statusCode).toBe(401);
  });

  it('profil : l’étudiant change son nom, jamais son rôle ni son blocage (Better Auth update-user)', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/update-user', headers: { cookie: studentCookie, 'content-type': 'application/json', origin: 'http://localhost:5173' }, payload: { name: 'Étudiant Renommé', role: 'admin', banned: false } });
    const [row] = await sql<{ name: string; role: string }[]>`select name, role from "user" where id = ${studentId}`;
    expect(row.role).toBe('student');
    // Better Auth refuse le champ role (400) ou l'ignore ; dans les deux cas le rôle reste « student ».
    if (res.statusCode === 200) expect(row.name).toBe('Étudiant Renommé');
    else expect(res.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/api/auth/update-user', headers: { cookie: studentCookie, 'content-type': 'application/json', origin: 'http://localhost:5173' }, payload: { name: 'Étudiant Renommé' } });
    expect(ok.statusCode).toBe(200);
    const [after] = await sql<{ name: string; role: string }[]>`select name, role from "user" where id = ${studentId}`;
    expect(after).toEqual({ name: 'Étudiant Renommé', role: 'student' });
    await sql`update "user" set name = 'Étudiant Test' where id = ${studentId}`; // nom attendu par les tests suivants
  });

  it('accès par rôle : étudiant 403 sur le tableau de bord, anonyme 401', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/teacher/students', headers: { cookie: studentCookie } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/teacher/students' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url: '/api/admin/users', headers: { cookie: studentCookie } })).statusCode).toBe(403);
  });

  it('code professeur invalide : refus clair, aucun compte créé', async () => {
    const mail = email('refus');
    const res = await app.inject({ method: 'POST', url: '/api/register', payload: { name: 'X', email: mail, password: PASSWORD, teacherCode: 'code-inexistant-test-auth1' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('INVITE_INVALID');
    const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from "user" where email = ${mail}`;
    expect(n).toBe(0);
  });

  it('admin : création d\'un code professeur (code montré une fois), inscription professeur avec ce code', async () => {
    await createOrPromoteAdmin(auth, sql, { email: adminMail, name: 'Admin Test', password: PASSWORD });
    adminCookie = await login(auth, adminMail);
    const created = await app.inject({ method: 'POST', url: '/api/admin/teacher-invites', headers: { cookie: adminCookie }, payload: { expires_in_days: 7, max_uses: 1 } });
    expect(created.statusCode).toBe(201);
    const { id, code } = created.json();
    createdInviteIds.push(id);
    expect(code).toBeTruthy();
    const [stored] = await sql<{ code_hash: string }[]>`select code_hash from teacher_invites where id = ${id}`;
    expect(stored.code_hash).toBe(hashInviteCode(code));
    expect(stored.code_hash).not.toContain(code);

    const reg = await app.inject({ method: 'POST', url: '/api/register', payload: { name: 'Prof Test', email: teacherMail, password: PASSWORD, teacherCode: code } });
    expect(reg.statusCode).toBe(201);
    expect(reg.json().user.role).toBe('teacher');
    const [inv] = await sql<{ uses: number }[]>`select uses from teacher_invites where id = ${id}`;
    expect(inv.uses).toBe(1);
    teacherCookie = await login(auth, teacherMail);
    // Le code est épuisé : une seconde inscription avec le même code est refusée.
    const again = await app.inject({ method: 'POST', url: '/api/register', payload: { name: 'Autre', email: otherMail, password: PASSWORD, teacherCode: code } });
    expect(again.statusCode).toBe(400);
    expect(again.json().error).toMatch(/maximum/);
  });

  it('liste des codes : sans code en clair ni empreinte', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/admin/teacher-invites', headers: { cookie: adminCookie } });
    expect(res.statusCode).toBe(200);
    const text = res.body;
    expect(text).not.toMatch(/code_hash/);
    expect(res.json().every((r: Record<string, unknown>) => !('code' in r))).toBe(true);
  });

  it('codes expiré et révoqué : refus avec le motif', async () => {
    const expiredCode = newInviteCode();
    const [expired] = await sql<{ id: string }[]>`
      insert into teacher_invites (code_hash, expires_at, max_uses) values (${hashInviteCode(expiredCode)}, now() - interval '1 day', 1) returning id`;
    createdInviteIds.push(expired.id);
    const e = await app.inject({ method: 'POST', url: '/api/register', payload: { name: 'X', email: email('exp'), password: PASSWORD, teacherCode: expiredCode } });
    expect(e.statusCode).toBe(400);
    expect(e.json().error).toMatch(/expiré/);

    const revokedCode = newInviteCode();
    const [revoked] = await sql<{ id: string }[]>`
      insert into teacher_invites (code_hash, expires_at, max_uses) values (${hashInviteCode(revokedCode)}, now() + interval '1 day', 5) returning id`;
    createdInviteIds.push(revoked.id);
    const rv = await app.inject({ method: 'POST', url: '/api/admin/teacher-invites/' + revoked.id + '/revoke', headers: { cookie: adminCookie } });
    expect(rv.statusCode).toBe(200);
    const r = await app.inject({ method: 'POST', url: '/api/register', payload: { name: 'X', email: email('rev'), password: PASSWORD, teacherCode: revokedCode } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toMatch(/révoqué/);
  });

  it('concurrence : cinq réservations simultanées d\'un code à usage unique, une seule réussit', async () => {
    const code = newInviteCode();
    const [inv] = await sql<{ id: string }[]>`
      insert into teacher_invites (code_hash, expires_at, max_uses) values (${hashInviteCode(code)}, now() + interval '1 day', 1) returning id`;
    createdInviteIds.push(inv.id);
    const results = await Promise.all([1, 2, 3, 4, 5].map(() => claimInvite(sql, code)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const [{ uses }] = await sql<{ uses: number }[]>`select uses from teacher_invites where id = ${inv.id}`;
    expect(uses).toBe(1);
  });

  it('lien students.user_id : l\'étudiant connecté a une ligne students liée à son compte', async () => {
    const link = makeAccountLinker(sql);
    await link(studentId);
    const [row] = await sql<{ user_id: string | null }[]>`select user_id from students where pseudonym = ${'acct-' + studentId}`;
    expect(row.user_id).toBe(studentId);
  });

  // PH2.3 : avant la phase 2, tout professeur voyait tout étudiant. Désormais il ne voit que les étudiants
  // inscrits à ses matières : hors périmètre, la liste est vide et le détail répond 404.
  it('tableau de bord professeur : cloisonné par matière ; détail 404 hors matière, 200 dans sa matière ; identifiant invalide : 400', async () => {
    const [{ id: rowId }] = await sql<{ id: string }[]>`select id from students where user_id = ${studentId}`;
    const [{ id: teacherId }] = await sql<{ id: string }[]>`select id from "user" where email = ${teacherMail}`;

    const before = await app.inject({ method: 'GET', url: '/api/teacher/students', headers: { cookie: teacherCookie } });
    expect(before.statusCode).toBe(200);
    expect(before.json().map((r: { id: string | null }) => r.id)).not.toContain(rowId);
    const hidden = await app.inject({ method: 'GET', url: `/api/teacher/students/${rowId}/profile`, headers: { cookie: teacherCookie } });
    expect(hidden.statusCode).toBe(404);

    const [{ id: subjectId }] = await sql<{ id: string }[]>`
      insert into subjects (code, name, kt_course_slug) values (${PREFIX + 'python'}, 'Matière de test', 'Python_programming') returning id`;
    await sql`insert into enrollments (user_id, subject_id) values (${teacherId}, ${subjectId}), (${studentId}, ${subjectId})`;

    const list = await app.inject({ method: 'GET', url: '/api/teacher/students', headers: { cookie: teacherCookie } });
    expect(list.statusCode).toBe(200);
    const row = list.json().find((r: { id: string | null }) => r.id === rowId);
    expect(row).toMatchObject({ name: 'Étudiant Test', subjects: ['Matière de test'], kt: true });
    const detail = await app.inject({ method: 'GET', url: `/api/teacher/students/${rowId}/profile`, headers: { cookie: teacherCookie } });
    expect(detail.statusCode).toBe(200);
    expect(detail.json().student.name).toBe('Étudiant Test');
    expect((await app.inject({ method: 'GET', url: '/api/teacher/students/pas-un-uuid/profile', headers: { cookie: teacherCookie } })).statusCode).toBe(400);
  });

  it('admin : pas de retrait de son propre rôle ; blocage d\'un étudiant ferme sa session', async () => {
    const [{ id: adminId }] = await sql<{ id: string }[]>`select id from "user" where email = ${adminMail}`;
    const self = await app.inject({ method: 'PATCH', url: `/api/admin/users/${adminId}/role`, headers: { cookie: adminCookie }, payload: { role: 'teacher' } });
    expect(self.statusCode).toBe(400);
    const selfBan = await app.inject({ method: 'POST', url: `/api/admin/users/${adminId}/ban`, headers: { cookie: adminCookie }, payload: {} });
    expect(selfBan.statusCode).toBe(400);

    const before = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: studentCookie } });
    expect(before.statusCode).toBe(200);
    const ban = await app.inject({ method: 'POST', url: `/api/admin/users/${studentId}/ban`, headers: { cookie: adminCookie }, payload: { reason: 'test' } });
    expect(ban.statusCode).toBe(200);
    const after = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie: studentCookie } });
    expect(after.statusCode).toBe(401);
    const unban = await app.inject({ method: 'POST', url: `/api/admin/users/${studentId}/unban`, headers: { cookie: adminCookie } });
    expect(unban.statusCode).toBe(200);
  });

  it('admin : changement de rôle d\'un autre compte', async () => {
    const res = await app.inject({ method: 'PATCH', url: `/api/admin/users/${studentId}/role`, headers: { cookie: adminCookie }, payload: { role: 'teacher' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().role).toBe('teacher');
    await sql`update "user" set role = 'student' where id = ${studentId}`;
  });
});
