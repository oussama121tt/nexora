// AUTH.1 — opérations SQL sur les codes professeur (teacher_invites).
import type { Sql } from '../db/pool.js';
import { hashInviteCode, inviteStatus, newInviteCode, type InviteStatus } from './invites.js';

export type ClaimResult = { ok: true; id: string } | { ok: false; status: Exclude<InviteStatus, 'valid'> | 'invalid' };

/**
 * Réserve une utilisation du code, de façon atomique : un seul UPDATE conditionnel (valide, non révoqué,
 * non expiré, uses < max_uses). Renvoie le motif de refus sinon.
 */
export async function claimInvite(sql: Sql, code: string, now: Date = new Date()): Promise<ClaimResult> {
  const hash = hashInviteCode(code);
  const [claimed] = await sql<{ id: string }[]>`
    update teacher_invites set uses = uses + 1
    where code_hash = ${hash} and revoked_at is null and expires_at > ${now} and uses < max_uses
    returning id`;
  if (claimed) return { ok: true, id: claimed.id };
  const [info] = await sql<{ id: string; expires_at: Date; max_uses: number; uses: number; revoked_at: Date | null }[]>`
    select id, expires_at, max_uses, uses, revoked_at from teacher_invites where code_hash = ${hash}`;
  if (!info) return { ok: false, status: 'invalid' };
  const status = inviteStatus(info, now);
  // « valid » ici = réservation perdue de justesse (concurrence) : traité comme épuisé.
  return { ok: false, status: status === 'valid' ? 'exhausted' : status };
}

/** Annule une réservation (inscription échouée après la réservation). */
export async function releaseInvite(sql: Sql, id: string): Promise<void> {
  await sql`update teacher_invites set uses = greatest(uses - 1, 0) where id = ${id}`;
}

export interface CreatedInvite {
  id: string;
  code: string;
  expires_at: Date;
  max_uses: number;
}

/** Crée un code : le code en clair n'est renvoyé qu'ici, une seule fois. */
export async function createInvite(sql: Sql, createdBy: string, expiresInDays: number, maxUses: number, now: Date = new Date()): Promise<CreatedInvite> {
  const code = newInviteCode();
  const expires = new Date(now.getTime() + expiresInDays * 24 * 60 * 60 * 1000);
  const [row] = await sql<{ id: string; expires_at: Date; max_uses: number }[]>`
    insert into teacher_invites (code_hash, created_by, expires_at, max_uses)
    values (${hashInviteCode(code)}, ${createdBy}, ${expires}, ${maxUses})
    returning id, expires_at, max_uses`;
  return { id: row.id, code, expires_at: row.expires_at, max_uses: row.max_uses };
}

export async function listInvites(sql: Sql) {
  return sql`
    select id, created_by, created_at, expires_at, max_uses, uses, revoked_at
    from teacher_invites order by created_at desc limit 200`;
}

export async function revokeInvite(sql: Sql, id: string): Promise<boolean> {
  const rows = await sql<{ id: string }[]>`
    update teacher_invites set revoked_at = now() where id = ${id} and revoked_at is null returning id`;
  return rows.length > 0;
}
