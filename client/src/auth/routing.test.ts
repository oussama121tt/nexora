// UI.1 — routage des pages de compte : redirections, accès par rôle, retour après connexion.
import { describe, it, expect } from 'vitest';
import { afterLoginTarget, canAccess, guardFor, homeFor, loginUrl, safeNext } from './routing.js';

describe('page d\'accueil par rôle', () => {
  it('étudiant → tableau de bord, professeur → /prof, admin → /admin, sans compte → tutrice', () => {
    expect(homeFor('student')).toBe('/tableau-de-bord'); // DASH.1 : le tableau de bord, plus la tutrice
    expect(homeFor('teacher')).toBe('/prof');
    expect(homeFor('admin')).toBe('/admin');
    expect(homeFor(null)).toBe('/');
  });
});

describe('page demandée (next) : seulement une page connue du site', () => {
  it('accepte les pages connues, en retirant la requête', () => {
    expect(safeNext('/profil')).toBe('/profil');
    expect(safeNext('/prof?x=1')).toBe('/prof');
    expect(safeNext('/')).toBe('/');
  });

  it('refuse les adresses externes, les chemins inconnus et les formes trompeuses', () => {
    expect(safeNext('https://example.test/profil')).toBeNull();
    expect(safeNext('//example.test')).toBeNull();
    expect(safeNext('/\\example.test')).toBeNull();
    expect(safeNext('/inconnue')).toBeNull();
    expect(safeNext('profil')).toBeNull();
    expect(safeNext('')).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
});

describe('accès par rôle', () => {
  it('profil : tout compte ; tableau de bord : professeur et admin ; administration : admin seul', () => {
    expect(canAccess('/profil', 'student')).toBe(true);
    expect(canAccess('/prof', 'student')).toBe(false);
    expect(canAccess('/prof', 'teacher')).toBe(true);
    expect(canAccess('/admin', 'teacher')).toBe(false);
    expect(canAccess('/admin', 'admin')).toBe(true);
    expect(canAccess('/profil', null)).toBe(false);
  });

  it('pages publiques : toujours accessibles', () => {
    expect(canAccess('/', null)).toBe(true);
    expect(canAccess('/connexion', null)).toBe(true);
    expect(canAccess('/inscription', null)).toBe(true);
  });
});

describe('garde des pages protégées', () => {
  it('sans connexion → connexion avec la page demandée', () => {
    expect(guardFor('/profil', null)).toEqual({ kind: 'login', next: '/profil' });
    expect(guardFor('/admin', null)).toEqual({ kind: 'login', next: '/admin' });
  });

  it('mauvais rôle → accès refusé', () => {
    expect(guardFor('/admin', 'student')).toEqual({ kind: 'forbidden' });
    expect(guardFor('/prof', 'student')).toEqual({ kind: 'forbidden' });
  });

  it('bon rôle → autorisé ; page publique → autorisée', () => {
    expect(guardFor('/prof', 'teacher')).toEqual({ kind: 'allow' });
    expect(guardFor('/connexion', null)).toEqual({ kind: 'allow' });
  });
});

describe('destination après connexion', () => {
  it('étudiant sans page demandée → tableau de bord ; professeur → /prof ; admin → /admin', () => {
    expect(afterLoginTarget('student', null)).toBe('/tableau-de-bord');
    expect(afterLoginTarget('teacher', null)).toBe('/prof');
    expect(afterLoginTarget('admin', null)).toBe('/admin');
  });

  it('page demandée accessible au rôle → retour à cette page', () => {
    expect(afterLoginTarget('student', '/profil')).toBe('/profil');
    expect(afterLoginTarget('teacher', '/prof')).toBe('/prof');
  });

  it('page demandée non accessible au rôle → page du rôle (pas de rebond vers un refus)', () => {
    expect(afterLoginTarget('student', '/admin')).toBe('/tableau-de-bord');
    expect(afterLoginTarget('teacher', '/admin')).toBe('/prof');
  });

  it('adresse externe demandée → ignorée', () => {
    expect(afterLoginTarget('student', 'https://example.test')).toBe('/tableau-de-bord');
  });
});

describe('adresse de connexion avec retour', () => {
  it('encode la page demandée', () => {
    expect(loginUrl('/profil')).toBe('/connexion?next=%2Fprofil');
  });
});

describe('EX.1 : page /exercices', () => {
  it('ouverte aux trois rôles, connexion exigée sans compte', async () => {
    const { guardFor, safeNext, EXERCISES_PATH } = await import('./routing.js');
    expect(guardFor(EXERCISES_PATH, 'student')).toEqual({ kind: 'allow' });
    expect(guardFor(EXERCISES_PATH, 'teacher')).toEqual({ kind: 'allow' });
    expect(guardFor(EXERCISES_PATH, null)).toEqual({ kind: 'login', next: EXERCISES_PATH });
    expect(safeNext('/exercices?id=abc')).toBe(EXERCISES_PATH);
  });
});

describe('DASH.1 — tableau de bord étudiant', () => {
  it('réservé aux étudiants ; la tutrice reste accessible et publique', () => {
    expect(guardFor('/tableau-de-bord', null)).toEqual({ kind: 'login', next: '/tableau-de-bord' });
    expect(guardFor('/tableau-de-bord', 'teacher')).toEqual({ kind: 'forbidden' });
    expect(guardFor('/tableau-de-bord', 'student')).toEqual({ kind: 'allow' });
    expect(guardFor('/', 'student')).toEqual({ kind: 'allow' });
    expect(afterLoginTarget('student', '/')).toBe('/');
  });
});
