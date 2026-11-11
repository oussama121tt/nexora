// AUTH.1 — textes et règles d'affichage des comptes.
import { describe, it, expect } from 'vitest';
import { roleLabel, masteryPercent, accountErrorMessage, passwordProblem, emailProblem } from './authText.js';

describe('libellés des rôles', () => {
  it('affiche le libellé français, ou « Compte » pour une valeur inconnue', () => {
    expect(roleLabel('student')).toBe('Étudiant');
    expect(roleLabel('teacher')).toBe('Professeur');
    expect(roleLabel('admin')).toBe('Administrateur');
    expect(roleLabel('superuser')).toBe('Compte');
    expect(roleLabel(null)).toBe('Compte');
  });
});

describe('maîtrise affichée', () => {
  it('arrondit en pourcentage et borne entre 0 et 100', () => {
    expect(masteryPercent(0.895)).toBe('90 %');
    expect(masteryPercent(1.4)).toBe('100 %');
    expect(masteryPercent(-0.2)).toBe('0 %');
    expect(masteryPercent(null)).toBe('—');
    expect(masteryPercent(Number.NaN)).toBe('—');
  });
});

describe('messages d\'erreur des comptes', () => {
  it('reprend le message clair du serveur quand il existe', () => {
    expect(accountErrorMessage(400, { error: 'Code professeur expiré.', code: 'INVITE_INVALID' })).toBe('Code professeur expiré.');
  });

  it('traduit les statuts sans message serveur', () => {
    expect(accountErrorMessage(401)).toBe('E-mail ou mot de passe incorrect.');
    expect(accountErrorMessage(403)).toMatch(/réservée/);
    expect(accountErrorMessage(429)).toMatch(/Trop de tentatives/);
    expect(accountErrorMessage(503)).toMatch(/indisponible/);
    expect(accountErrorMessage(500)).toMatch(/erreur/);
  });

  it('ignore un message de validation brut et utilise le libellé du statut', () => {
    expect(accountErrorMessage(400, { error: 'champs invalides', code: 'VALIDATION_ERROR' })).toBe('champs invalides');
  });
});

describe('règles de saisie', () => {
  it('mot de passe : 8 caractères minimum, 128 maximum', () => {
    expect(passwordProblem('1234567')).toMatch(/8 caractères/);
    expect(passwordProblem('12345678')).toBeNull();
    expect(passwordProblem('x'.repeat(129))).toMatch(/128/);
  });

  it('e-mail : forme simple vérifiée, 254 caractères maximum', () => {
    expect(emailProblem('eleve@example.test')).toBeNull();
    expect(emailProblem('pas-un-mail')).toMatch(/invalide/);
    expect(emailProblem(`${'a'.repeat(250)}@x.test`)).toMatch(/invalide/);
  });
});
