// AUTH.1 — npm run auth:create-admin : crée le compte administrateur, ou promeut un compte existant.
// Le mot de passe est saisi deux fois, masqué ; il n'est jamais passé en argument ni affiché.
import "../net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import 'dotenv/config';
import { askHidden, askLine } from './cli.js';
import { buildAuth, createAuthPool } from './config.js';
import { createOrPromoteAdmin } from './accounts.js';
import { openDb, closeDb } from '../db/pool.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function main(): Promise<number> {
  // Saisie masquée : terminal interactif obligatoire (sans lui, les questions ne reçoivent pas de réponse).
  if (!process.stdin.isTTY) {
    console.error('auth:create-admin doit être lancé dans un terminal interactif. Aucun compte modifié.');
    return 1;
  }
  const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
  if (!url) {
    console.error('Aucune base configurée (DATABASE_URL_DIRECT ou DATABASE_URL dans server/.env).');
    return 1;
  }
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    console.error('BETTER_AUTH_SECRET absent de server/.env : impossible de créer un compte.');
    return 1;
  }

  const email = (await askLine('E-mail de l\'administrateur : ')).toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) {
    console.error('E-mail invalide.');
    return 1;
  }
  const name = await askLine('Nom affiché : ');
  if (name.length < 1 || name.length > 100) {
    console.error('Nom requis (100 caractères maximum).');
    return 1;
  }
  const password = await askHidden('Mot de passe (8 caractères minimum) : ');
  const confirm = await askHidden('Confirmer le mot de passe : ');
  if (password !== confirm) {
    console.error('Les deux saisies ne correspondent pas. Aucun compte modifié.');
    return 1;
  }
  if (password.length < 8 || password.length > 128) {
    console.error('Mot de passe : entre 8 et 128 caractères. Aucun compte modifié.');
    return 1;
  }

  const pool = createAuthPool(url);
  const sql = openDb(url);
  try {
    const auth = buildAuth(pool, { secret, production: process.env.NODE_ENV === 'production' });
    const result = await createOrPromoteAdmin(auth, sql, { email, name, password });
    console.log(result.created
      ? 'Compte administrateur créé.'
      : 'Compte existant promu administrateur (mot de passe inchangé).');
    return 0;
  } catch (err) {
    // Pas de détail brut : il peut contenir une adresse de connexion ou une valeur sensible.
    console.error(`Échec de la création du compte (code ${(err as { code?: string }).code ?? 'inconnu'}).`);
    return 1;
  } finally {
    await pool.end().catch(() => undefined);
    await closeDb(sql);
  }
}

main()
  .catch(() => {
    // Saisie impossible (pas de terminal, ou interruption) : aucun compte modifié.
    console.error('Saisie interactive requise dans un terminal. Aucun compte modifié.');
    return 1;
  })
  .then((code) => { process.exitCode = code; });
