// AUTH.1 — tests unitaires : règle d'identité, rôles, codes professeur, protections admin, gardes de rôle.
import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { decideIdentity, allowAnonymousByDefault, studentKeyFor } from './identity.js';
import { hasAnyRole, TEACHER_PLUS, ADMIN_ONLY, isRole } from './roles.js';
import { inviteStatus, hashInviteCode, newInviteCode, type InviteRow } from './invites.js';
import { checkRoleChange, checkBan } from './adminRules.js';
import { requireUser, type SessionDeps } from './session.js';
import type { FastifyRequest } from 'fastify';

const USER_ID = '3f2c1d4e-0000-4000-8000-000000000001';
const VALID_SESSION = 'test-auth1-session';

describe('règle d\'identité (connecté → démo → 401)', () => {
  it('utilisateur connecté : son étudiant (clé du compte), quel que soit l\'en-tête', () => {
    const d = decideIdentity({ user: { id: USER_ID, role: 'student', banned: false }, sessionHeader: 'autre-chose', allowAnonymous: false });
    expect(d).toEqual({ ok: true, key: studentKeyFor(USER_ID), userId: USER_ID, role: 'student' });
  });

  it('compte bloqué : 401, sans repli sur le mode démo', () => {
    const d = decideIdentity({ user: { id: USER_ID, role: 'student', banned: true }, sessionHeader: VALID_SESSION, allowAnonymous: true });
    expect(d).toMatchObject({ ok: false, status: 401, code: 'UNAUTHENTICATED' });
  });

  it('pas de connexion, démo autorisée, en-tête valide : pseudonyme d\'en-tête', () => {
    const d = decideIdentity({ user: null, sessionHeader: VALID_SESSION, allowAnonymous: true });
    expect(d).toEqual({ ok: true, key: VALID_SESSION, userId: null, role: null });
  });

  it('pas de connexion, démo autorisée, en-tête absent ou invalide : 400 comme avant', () => {
    expect(decideIdentity({ user: null, sessionHeader: undefined, allowAnonymous: true })).toMatchObject({ ok: false, status: 400, code: 'SESSION_INVALID' });
    expect(decideIdentity({ user: null, sessionHeader: 'x', allowAnonymous: true })).toMatchObject({ ok: false, status: 400 });
  });

  it('pas de connexion, démo interdite : 401', () => {
    expect(decideIdentity({ user: null, sessionHeader: VALID_SESSION, allowAnonymous: false })).toMatchObject({ ok: false, status: 401, code: 'UNAUTHENTICATED' });
  });

  it('démo : vraie hors production, fausse en production, forçable par ALLOW_ANONYMOUS_DEMO', () => {
    expect(allowAnonymousByDefault({ NODE_ENV: 'development' })).toBe(true);
    expect(allowAnonymousByDefault({ NODE_ENV: 'test' })).toBe(true);
    expect(allowAnonymousByDefault({ NODE_ENV: 'production' })).toBe(false);
    expect(allowAnonymousByDefault({ NODE_ENV: 'production', ALLOW_ANONYMOUS_DEMO: '1' })).toBe(true);
    expect(allowAnonymousByDefault({ NODE_ENV: 'development', ALLOW_ANONYMOUS_DEMO: '0' })).toBe(false);
  });
});

describe('rôles', () => {
  it('reconnaît les trois rôles et seulement eux', () => {
    expect(isRole('student') && isRole('teacher') && isRole('admin')).toBe(true);
    expect(isRole('superuser')).toBe(false);
    expect(isRole(null)).toBe(false);
  });

  it('listes d\'accès : professeur ou plus pour le tableau de bord, admin seul pour l\'administration', () => {
    expect(hasAnyRole('teacher', TEACHER_PLUS)).toBe(true);
    expect(hasAnyRole('admin', TEACHER_PLUS)).toBe(true);
    expect(hasAnyRole('student', TEACHER_PLUS)).toBe(false);
    expect(hasAnyRole('teacher', ADMIN_ONLY)).toBe(false);
    expect(hasAnyRole('admin', ADMIN_ONLY)).toBe(true);
    expect(hasAnyRole(null, TEACHER_PLUS)).toBe(false);
  });
});

describe('codes professeur : cycle de vie', () => {
  const now = new Date('2026-11-11T12:00:00Z');
  const row = (over: Partial<InviteRow>): InviteRow => ({
    expires_at: new Date('2026-12-01T00:00:00Z'),
    max_uses: 1,
    uses: 0,
    revoked_at: null,
    ...over,
  });

  it('valide : non expiré, non révoqué, utilisations restantes', () => {
    expect(inviteStatus(row({}), now)).toBe('valid');
  });

  it('expiré : date passée (à l\'instant exact, expiré)', () => {
    expect(inviteStatus(row({ expires_at: new Date('2026-11-01T00:00:00Z') }), now)).toBe('expired');
    expect(inviteStatus(row({ expires_at: now }), now)).toBe('expired');
  });

  it('révoqué : prime sur tout le reste', () => {
    expect(inviteStatus(row({ revoked_at: new Date('2026-11-10T00:00:00Z'), uses: 1 }), now)).toBe('revoked');
  });

  it('épuisé : uses atteint max_uses', () => {
    expect(inviteStatus(row({ uses: 1, max_uses: 1 }), now)).toBe('exhausted');
    expect(inviteStatus(row({ uses: 2, max_uses: 3 }), now)).toBe('valid');
  });

  it('code : haché SHA-256 (jamais le code en clair), 32 octets aléatoires à chaque création', () => {
    const code = newInviteCode();
    expect(hashInviteCode(code)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashInviteCode(code)).not.toContain(code);
    expect(hashInviteCode(code)).toBe(hashInviteCode(code));
    expect(newInviteCode()).not.toBe(newInviteCode());
    expect(code.length).toBeGreaterThanOrEqual(40);
  });
});

describe('protections de l\'administrateur', () => {
  it('un admin ne peut pas retirer son propre rôle admin', () => {
    expect(checkRoleChange(USER_ID, USER_ID, 'teacher')).toMatchObject({ ok: false });
    expect(checkRoleChange(USER_ID, USER_ID, 'student')).toMatchObject({ ok: false });
    expect(checkRoleChange(USER_ID, USER_ID, 'admin')).toEqual({ ok: true, role: 'admin' });
  });

  it('un admin peut changer le rôle d\'un autre compte ; rôle inconnu refusé', () => {
    expect(checkRoleChange(USER_ID, 'autre', 'teacher')).toEqual({ ok: true, role: 'teacher' });
    expect(checkRoleChange(USER_ID, 'autre', 'superuser')).toMatchObject({ ok: false });
  });

  it('un admin ne peut pas se bloquer lui-même, mais peut bloquer un autre compte', () => {
    expect(checkBan(USER_ID, USER_ID)).toMatchObject({ ok: false });
    expect(checkBan(USER_ID, 'autre')).toEqual({ ok: true });
  });
});

describe('garde de rôle requireUser (sans base)', () => {
  function appWith(user: { id: string; name: string; email: string; role: string | null; banned: boolean | null } | null) {
    const fake = {
      api: {
        getSession: async () => (user ? { user, session: {} } : null),
      },
    };
    const deps: SessionDeps = { auth: fake as unknown as SessionDeps['auth'], allowAnonymous: true };
    const app = Fastify();
    app.get('/guarded', async (request, reply) => {
      const u = await requireUser(deps, request as FastifyRequest, reply, TEACHER_PLUS);
      if (!u) return reply;
      return { ok: true, role: u.role };
    });
    return app;
  }

  it('sans connexion : 401', async () => {
    const res = await appWith(null).inject({ method: 'GET', url: '/guarded' });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('UNAUTHENTICATED');
  });

  it('étudiant connecté sur une route professeur : 403', async () => {
    const res = await appWith({ id: USER_ID, name: 'E', email: 'e@x.test', role: 'student', banned: false }).inject({ method: 'GET', url: '/guarded' });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('FORBIDDEN');
  });

  it('professeur connecté : 200', async () => {
    const res = await appWith({ id: USER_ID, name: 'P', email: 'p@x.test', role: 'teacher', banned: false }).inject({ method: 'GET', url: '/guarded' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, role: 'teacher' });
  });

  it('compte bloqué : 401 même avec un rôle professeur', async () => {
    const res = await appWith({ id: USER_ID, name: 'P', email: 'p@x.test', role: 'teacher', banned: true }).inject({ method: 'GET', url: '/guarded' });
    expect(res.statusCode).toBe(401);
  });
});
