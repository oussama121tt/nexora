// ADMIN.1 — logique des filtres de la liste des comptes.
import { describe, it, expect } from 'vitest';
import { parseAdminFilters, buildAdminQuery, filterUsers, roleCounts, paginate, hasActiveFilters, accountCountText, ADMIN_PAGE_SIZE, type AdminUserLike } from './adminFilters.js';

const users: AdminUserLike[] = [
  { name: 'Alice Étudiante', email: 'alice@nexora.test', role: 'student', banned: false },
  { name: 'Bob Étudiant', email: 'bob@nexora.test', role: 'student', banned: true },
  { name: 'Claire Prof', email: 'claire@nexora.test', role: 'teacher', banned: false },
  { name: 'David Prof', email: 'david@example.test', role: 'teacher', banned: true },
  { name: 'Eve Admin', email: 'eve@nexora.test', role: 'admin', banned: false },
];

describe('lecture de l\'URL', () => {
  it('valeurs connues lues telles quelles', () => {
    expect(parseAdminFilters('?role=teacher&status=banned&q=claire')).toEqual({ role: 'teacher', status: 'banned', q: 'claire' });
  });

  it('valeur inconnue = « Tous »', () => {
    expect(parseAdminFilters('?role=superuser&status=zzz')).toEqual({ role: 'all', status: 'all', q: '' });
    expect(parseAdminFilters('')).toEqual({ role: 'all', status: 'all', q: '' });
  });

  it('écriture : seuls les filtres non par défaut apparaissent, aller-retour stable', () => {
    expect(buildAdminQuery({ role: 'all', status: 'all', q: '' })).toBe('');
    expect(buildAdminQuery({ role: 'teacher', status: 'all', q: '' })).toBe('?role=teacher');
    const state = { role: 'teacher' as const, status: 'active' as const, q: 'prof' };
    expect(parseAdminFilters(buildAdminQuery(state))).toEqual(state);
  });

  it('hasActiveFilters détecte tout filtre actif', () => {
    expect(hasActiveFilters({ role: 'all', status: 'all', q: '' })).toBe(false);
    expect(hasActiveFilters({ role: 'all', status: 'banned', q: '' })).toBe(true);
    expect(hasActiveFilters({ role: 'all', status: 'all', q: '  x ' })).toBe(true);
  });
});

describe('filtre combiné', () => {
  it('rôle seul', () => {
    expect(filterUsers(users, { role: 'teacher', status: 'all', q: '' }).map((u) => u.name)).toEqual(['Claire Prof', 'David Prof']);
  });

  it('statut seul', () => {
    expect(filterUsers(users, { role: 'all', status: 'banned', q: '' }).map((u) => u.name)).toEqual(['Bob Étudiant', 'David Prof']);
    expect(filterUsers(users, { role: 'all', status: 'active', q: '' })).toHaveLength(3);
  });

  it('rôle et statut combinés', () => {
    expect(filterUsers(users, { role: 'teacher', status: 'active', q: '' }).map((u) => u.name)).toEqual(['Claire Prof']);
  });

  it('recherche sans casse, sur le nom ou l\'e-mail, combinée au rôle', () => {
    expect(filterUsers(users, { role: 'all', status: 'all', q: 'EXAMPLE' }).map((u) => u.name)).toEqual(['David Prof']);
    expect(filterUsers(users, { role: 'student', status: 'all', q: 'bob' }).map((u) => u.name)).toEqual(['Bob Étudiant']);
    expect(filterUsers(users, { role: 'admin', status: 'all', q: 'bob' })).toEqual([]);
  });

  it('aucun résultat', () => {
    expect(filterUsers(users, { role: 'student', status: 'all', q: 'zzzz' })).toEqual([]);
  });
});

describe('compteurs par rôle', () => {
  it('compte sur la liste complète, indépendamment des autres filtres', () => {
    expect(roleCounts(users)).toEqual({ all: 5, student: 2, teacher: 2, admin: 1 });
  });
});

describe('pagination après filtre', () => {
  const many = Array.from({ length: 45 }, (_, i) => ({ name: `u${i}`, email: `u${i}@x.test`, role: 'student', banned: false }));

  it('pages calculées sur les lignes filtrées', () => {
    const rows = filterUsers(many, { role: 'student', status: 'all', q: 'u1' });
    const p = paginate(rows, 0);
    expect(p.pages).toBe(Math.ceil(rows.length / ADMIN_PAGE_SIZE));
    expect(p.rows.length).toBeLessThanOrEqual(ADMIN_PAGE_SIZE);
  });

  it('dernière page partielle, page hors bornes ramenée', () => {
    const p = paginate(many, 2);
    expect(p).toMatchObject({ page: 2, pages: 3 });
    expect(p.rows).toHaveLength(5);
    expect(paginate(many, 99).page).toBe(2);
    expect(paginate(many, -4).page).toBe(0);
  });

  it('liste vide : une page, aucune ligne', () => {
    expect(paginate([], 3)).toEqual({ page: 0, pages: 1, rows: [] });
  });
});

describe('texte du nombre de comptes', () => {
  it('singulier et pluriel', () => {
    expect(accountCountText(1)).toBe('1 compte');
    expect(accountCountText(0)).toBe('0 compte');
    expect(accountCountText(3)).toBe('3 comptes');
  });
});
