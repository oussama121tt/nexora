// AUTH.1 — ligne students d'un compte connecté (pseudonyme « acct-<id> », user_id = compte).
// Nom et e-mail restent dans la table "user" : jamais dans students ni interactions.
import type { Sql } from '../db/pool.js';
import { studentKeyFor } from './identity.js';

const LINKED_MAX = 5000;

export function makeAccountLinker(sql: Sql): (userId: string) => Promise<void> {
  const linked = new Set<string>();
  return async (userId: string) => {
    if (linked.has(userId)) return;
    try {
      await sql`
        insert into students (pseudonym, user_id) values (${studentKeyFor(userId)}, ${userId})
        on conflict (pseudonym) do update set user_id = excluded.user_id`;
      if (linked.size >= LINKED_MAX) linked.clear();
      linked.add(userId);
    } catch {
      // Base indisponible : la requête suivante réessaiera ; le détail n'est pas journalisé.
    }
  };
}
