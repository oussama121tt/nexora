// DROITS — journal des actions administratives sensibles (migration 018_audit_log.sql, docs/PERMISSIONS.md).
// Écrit APRÈS la réussite de l'action : une action refusée ou en erreur n'est pas journalisée. Si l'écriture du
// journal échoue, l'action (déjà faite) n'est pas annulée : l'échec est consigné dans le log serveur.
import type { FastifyBaseLogger } from 'fastify';
import type { Exec, Sql } from '../db/pool.js';
import type { CurrentUser } from './session.js';

export type AuditAction =
  | 'user.role' | 'user.ban' | 'user.unban'
  | 'invite.create' | 'invite.revoke'
  | 'level.create' | 'level.update' | 'level.delete'
  | 'subject.create' | 'subject.update'
  | 'enrollment.add' | 'enrollment.remove'
  | 'level.choose';

export interface AuditEntry {
  action: AuditAction;
  targetType: 'user' | 'invite' | 'level' | 'subject' | 'enrollment';
  targetId: string | null;
  details?: Record<string, unknown>;
}

export async function audit(sql: Sql | Exec, actor: Pick<CurrentUser, 'id' | 'name'>, e: AuditEntry, log?: FastifyBaseLogger): Promise<void> {
  try {
    await sql`
      insert into audit_log (actor_id, actor_name, action, target_type, target_id, details)
      values (${actor.id}, ${actor.name ?? null}, ${e.action}, ${e.targetType}, ${e.targetId}, ${sql.json((e.details ?? {}) as never)})`;
  } catch (err) {
    log?.error({ err: (err as Error).message, audit: e }, 'journal d’audit : écriture impossible');
  }
}

export interface AuditRow {
  id: string; actor_id: string | null; actor_name: string | null; action: string; target_type: string;
  target_id: string | null; details: Record<string, unknown>; created_at: Date;
}

export async function recentAudit(sql: Sql, limit = 200): Promise<AuditRow[]> {
  return sql<AuditRow[]>`
    select id::text, actor_id, actor_name, action, target_type, target_id, details, created_at
    from audit_log order by created_at desc, id desc limit ${limit}`;
}
