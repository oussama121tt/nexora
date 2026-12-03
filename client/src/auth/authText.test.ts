// AUTH.1 — textes et règles d'affichage des comptes.
import { describe, it, expect } from 'vitest';
import { roleLabel, masteryPercent, accountErrorMessage, authPageErrorMessage, passwordProblem, emailProblem, ORIGIN_REFUSED_MESSAGE, ACCOUNT_BLOCKED_MESSAGE, SIGNIN_REFUSED_MESSAGE, registerFailureView, UNAVAILABLE_MESSAGE, isUnreachableResponse } from './authText.js';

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

describe('FIX.1 — 403 sur /connexion et /inscription', () => {
  it('origine refusée (INVALID_ORIGIN) : adresse à utiliser', () => {
    expect(authPageErrorMessage(403, { code: 'INVALID_ORIGIN', message: 'Invalid origin' })).toBe(ORIGIN_REFUSED_MESSAGE);
    expect(ORIGIN_REFUSED_MESSAGE).toBe("Adresse non reconnue. Ouvrez l'application sur http://localhost:5173.");
  });

  it('origine reconnue au message exact quand le code manque', () => {
    expect(authPageErrorMessage(403, { message: 'Invalid origin' })).toBe(ORIGIN_REFUSED_MESSAGE);
  });

  it('compte bloqué (BANNED_USER) : message dédié', () => {
    expect(authPageErrorMessage(403, { code: 'BANNED_USER', message: 'You have been banned' })).toBe(ACCOUNT_BLOCKED_MESSAGE);
    expect(ACCOUNT_BLOCKED_MESSAGE).toBe("Ce compte est bloqué. Contactez l'administration.");
  });

  it('autre 403 : message générique, jamais « réservée à un autre rôle »', () => {
    expect(authPageErrorMessage(403)).toBe(SIGNIN_REFUSED_MESSAGE);
    expect(authPageErrorMessage(403, { message: 'Forbidden' })).toBe('Connexion refusée par le serveur. Réessayez.');
    expect(authPageErrorMessage(403)).not.toMatch(/réservée/);
  });

  it('les autres statuts gardent leur message', () => {
    expect(authPageErrorMessage(401, { code: 'INVALID_EMAIL_OR_PASSWORD' })).toBe('E-mail ou mot de passe incorrect.');
    expect(authPageErrorMessage(429, undefined, '30')).toMatch(/30 secondes/);
    expect(authPageErrorMessage(409)).toMatch(/existe déjà/);
  });

  it('les pages protégées par rôle gardent « réservée à un autre rôle » sans corps explicite', () => {
    expect(accountErrorMessage(403)).toMatch(/réservée à un autre rôle/);
    expect(accountErrorMessage(403, { error: 'accès réservé à un autre rôle', code: 'FORBIDDEN' })).toBe('accès réservé à un autre rôle');
  });
});

describe('FIX.1c — base ou serveur indisponible à la connexion et à l\'inscription', () => {
  it('500 et 503 : message d\'attente, même si le serveur envoie un message d\'erreur', () => {
    expect(authPageErrorMessage(500)).toBe('Service momentanément indisponible. Réessayez dans quelques secondes.');
    expect(authPageErrorMessage(503, { error: 'base indisponible', code: 'DB_UNAVAILABLE' })).toBe(UNAVAILABLE_MESSAGE);
    expect(authPageErrorMessage(500, { error: 'inscription impossible, réessayez', code: 'REGISTER_FAILED' })).toBe(UNAVAILABLE_MESSAGE);
  });

  it('les autres statuts ne changent pas', () => {
    expect(authPageErrorMessage(401)).toBe('E-mail ou mot de passe incorrect.');
    expect(authPageErrorMessage(400, { error: 'Code professeur expiré.', code: 'INVITE_INVALID' })).toBe('Code professeur expiré.');
    expect(authPageErrorMessage(404)).toBe('Élément introuvable.');
  });
});

describe('FIX.1b — inscription créée, connexion automatique refusée', () => {
  it('compte créé + origine refusée : message d origine et avis « Compte créé. Connectez-vous. »', () => {
    const message = authPageErrorMessage(403, { code: 'INVALID_ORIGIN', message: 'Invalid origin' });
    const view = registerFailureView(true, message);
    expect(view.message).toBe(ORIGIN_REFUSED_MESSAGE);
    expect(view.message).not.toMatch(/réservée/);
    expect(view.notice).toBe('Compte créé. Connectez-vous.');
  });

  it('compte non créé : aucun avis, le message d erreur seul', () => {
    const view = registerFailureView(false, ORIGIN_REFUSED_MESSAGE);
    expect(view.notice).toBeNull();
    expect(view.message).toBe(ORIGIN_REFUSED_MESSAGE);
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

describe('serveur API injoignable (proxy Vite)', () => {
  it('5xx sans corps JSON : injoignable ; avec corps JSON : erreur du serveur', () => {
    expect(isUnreachableResponse(500, false)).toBe(true);
    expect(isUnreachableResponse(502, false)).toBe(true);
    expect(isUnreachableResponse(500, true)).toBe(false);
    expect(isUnreachableResponse(404, false)).toBe(false);
  });
});
