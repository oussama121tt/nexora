// PH2.2 — sans base : les gardes de rôle répondent avant toute requête SQL, et le référentiel S1 est valide.
import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import type { Auth } from '../auth/config.js';
import type { Sql } from '../db/pool.js';
import { subjectRoutes } from './subjects.js';
import { loadReference } from '../db/seedSubjects.js';

function authAs(role: string | null): Auth {
  return {
    api: {
      getSession: async () => (role ? { user: { id: `u-${role}`, name: 'Test', email: 't@example.test', role, banned: false }, session: { id: 's' } } : null),
    },
  } as unknown as Auth;
}
// Faux client SQL : s'il est appelé, la garde a laissé passer et le test échoue.
const noSql = (() => { throw new Error('la base ne doit pas être appelée'); }) as unknown as Sql;

const ADMIN_ROUTES: Array<[string, string]> = [
  ['GET', '/api/admin/levels'],
  ['POST', '/api/admin/levels'],
  ['PATCH', '/api/admin/levels/00000000-0000-0000-0000-000000000000'],
  ['DELETE', '/api/admin/levels/00000000-0000-0000-0000-000000000000'],
  ['GET', '/api/admin/kt-courses'],
  ['GET', '/api/admin/subjects'],
  ['POST', '/api/admin/subjects'],
  ['PATCH', '/api/admin/subjects/00000000-0000-0000-0000-000000000000'],
  ['GET', '/api/admin/subjects/00000000-0000-0000-0000-000000000000/enrollments'],
  ['POST', '/api/admin/subjects/00000000-0000-0000-0000-000000000000/enrollments'],
  ['DELETE', '/api/admin/subjects/00000000-0000-0000-0000-000000000000/enrollments/u-1'],
];

async function inject(role: string | null, method: string, url: string) {
  const app = Fastify();
  await app.register(subjectRoutes({ session: { auth: authAs(role), allowAnonymous: true }, sql: noSql, ktCatalog: 'gi-v1' }), { prefix: '/api' });
  await app.ready();
  try {
    return await app.inject({ method: method as 'GET', url, payload: method === 'GET' || method === 'DELETE' ? undefined : {} });
  } finally {
    await app.close();
  }
}

describe('routes matières : gardes de rôle', () => {
  it.each(ADMIN_ROUTES)('enseignant : %s %s → 403', async (method, url) => {
    const res = await inject('teacher', method, url);
    expect(res.statusCode).toBe(403);
  });
  it.each(ADMIN_ROUTES)('étudiant : %s %s → 403', async (method, url) => {
    expect((await inject('student', method, url)).statusCode).toBe(403);
  });
  it.each(ADMIN_ROUTES)('anonyme (même en mode démo) : %s %s → 401', async (method, url) => {
    expect((await inject(null, method, url)).statusCode).toBe(401);
  });
  it('étudiant : /api/teacher/subjects → 403', async () => {
    expect((await inject('student', 'GET', '/api/teacher/subjects')).statusCode).toBe(403);
  });
  it('anonyme : /api/me/subjects → 401', async () => {
    expect((await inject(null, 'GET', '/api/me/subjects')).statusCode).toBe(401);
  });
});

describe('référentiel des matières (db/reference/subjects.json)', () => {
  const ref = loadReference();
  it('codes uniques et conformes aux contraintes de la migration 007', () => {
    const codes = ref.subjects.map((s) => s.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of codes) expect(c).toMatch(/^[a-z0-9][a-z0-9-]{0,63}$/);
    for (const l of ref.levels) expect(l.code).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
  });
  it('chaque niveau cité existe ; 11 matières S1 + le parcours Python existant', () => {
    const levels = new Set(ref.levels.map((l) => l.code));
    for (const s of ref.subjects) if (s.level) expect(levels.has(s.level)).toBe(true);
    expect(ref.subjects.filter((s) => s.level === 'S1')).toHaveLength(12); // 11 de l'archive S1 + Python (27/11)
    expect(ref.subjects.find((s) => s.code === 'programmation-python')?.kt_course_slug).toBe('Python_programming');
  });
});
