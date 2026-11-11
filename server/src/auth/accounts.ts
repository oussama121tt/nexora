// AUTH.1 — création et promotion de comptes (utilisé par les commandes auth:create-admin et auth:seed-dev).
import { hashPassword } from 'better-auth/crypto';
import type { Auth } from './config.js';
import type { Sql } from '../db/pool.js';
import type { Role } from './roles.js';

export interface AccountInput {
  email: string;
  name: string;
  password: string;
}

/** Crée un compte (rôle student par défaut) ou renvoie l'existant. Le mot de passe n'est jamais journalisé. */
async function ensureAccount(auth: Auth, sql: Sql, input: AccountInput): Promise<{ id: string; created: boolean }> {
  const [existing] = await sql<{ id: string }[]>`select id from "user" where email = ${input.email}`;
  if (existing) return { id: existing.id, created: false };
  const res = await auth.api.signUpEmail({ body: { email: input.email, password: input.password, name: input.name } });
  return { id: res.user.id, created: true };
}

async function setRole(sql: Sql, id: string, role: Role): Promise<void> {
  await sql`update "user" set role = ${role} where id = ${id}`;
}

/**
 * Crée le compte administrateur, ou promeut un compte existant. Un compte existant garde son mot de passe.
 */
export async function createOrPromoteAdmin(auth: Auth, sql: Sql, input: AccountInput): Promise<{ id: string; created: boolean }> {
  const result = await ensureAccount(auth, sql, input);
  await setRole(sql, result.id, 'admin');
  return result;
}

/**
 * Comptes de développement : crée ou met à jour trois comptes (admin, professeur, étudiant).
 * Mise à jour : rôle, nom et mot de passe (haché) pour les comptes existants.
 */
export async function seedDevAccounts(
  auth: Auth,
  sql: Sql,
  accounts: Array<AccountInput & { role: Role }>,
): Promise<Array<{ email: string; role: Role; created: boolean }>> {
  const out: Array<{ email: string; role: Role; created: boolean }> = [];
  for (const account of accounts) {
    const result = await ensureAccount(auth, sql, account);
    await setRole(sql, result.id, account.role);
    if (!result.created) {
      // Compte existant : on réaligne le mot de passe de test sur la valeur fournie au lancement.
      const hash = await hashPassword(account.password);
      await sql`update account set password = ${hash} where "userId" = ${result.id} and "providerId" = 'credential'`;
    }
    out.push({ email: account.email, role: account.role, created: result.created });
  }
  return out;
}
