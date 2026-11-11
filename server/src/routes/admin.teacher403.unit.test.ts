// UI.1b — un professeur reçoit 403 sur chaque route /api/admin/*. Sans base : session simulée.
// Le faux client SQL lève une erreur s'il est appelé : si la garde laissait passer, le test échouerait.
import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import type { Auth } from '../auth/config.js';
import type { Sql } from '../db/pool.js';
import { adminRoutes } from './admin.js';

const TEACHER_ID = 'teacher-test-1';
const ROUTES: Array<[string, string]> = [
  ['GET', '/api/admin/users'],
  ['PATCH', '/api/admin/users/student-1/role'],
  ['POST', '/api/admin/users/student-1/ban'],
  ['POST', '/api/admin/users/student-1/unban'],
  ['GET', '/api/admin/teacher-invites'],
  ['POST', '/api/admin/teacher-invites'],
  ['POST', '/api/admin/teacher-invites/invite-1/revoke'],
];

function teacherAuth(): Auth {
  return {
    api: {
      getSession: async () => ({
        user: { id: TEACHER_ID, name: 'Professeur test', email: 'prof-test@example.test', role: 'teacher', banned: false },
        session: { id: 's1' },
      }),
    },
  } as unknown as Auth;
}

const noSql = (() => { throw new Error('la base ne doit pas être appelée pour un professeur'); }) as unknown as Sql;

describe('routes /api/admin/* : professeur refusé', () => {
  it.each(ROUTES)('%s %s → 403', async (method, url) => {
    const app = Fastify();
    await app.register(adminRoutes({ session: { auth: teacherAuth(), allowAnonymous: false }, sql: noSql }), { prefix: '/api' });
    await app.ready();
    try {
      const res = await app.inject({
        method: method as 'GET' | 'POST' | 'PATCH',
        url,
        headers: { cookie: 'session=sans-importance' },
        payload: method === 'GET' ? undefined : {},
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().code).toBe('FORBIDDEN');
    } finally {
      await app.close();
    }
  });
});
