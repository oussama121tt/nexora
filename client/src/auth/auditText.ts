// DROITS — libellés du journal d'audit (page /admin).
import type { AuditRow } from './accountApi.js';

const ACTIONS: Record<string, string> = {
  'user.role': 'Rôle modifié',
  'user.ban': 'Compte bloqué',
  'user.unban': 'Compte débloqué',
  'invite.create': 'Code professeur créé',
  'invite.revoke': 'Code professeur révoqué',
  'level.create': 'Niveau créé',
  'level.update': 'Niveau modifié',
  'level.delete': 'Niveau supprimé',
  'subject.create': 'Matière créée',
  'subject.update': 'Matière modifiée',
  'enrollment.add': 'Inscription ajoutée',
  'enrollment.remove': 'Inscription retirée',
};

export function auditActionLabel(action: string): string {
  return ACTIONS[action] ?? action;
}

/** Détail lisible : « student → teacher », « compte … », etc. Les valeurs viennent du serveur, jamais inventées. */
export function auditDetail(r: AuditRow, names: Map<string, string>): string {
  const who = (id: unknown) => (typeof id === 'string' ? names.get(id) ?? id : '');
  const d = r.details ?? {};
  switch (r.action) {
    case 'user.role': return `${who(r.targetId)} : ${String(d.from ?? '?')} → ${String(d.to ?? '?')}`;
    case 'user.ban': return `${who(r.targetId)}${d.reason ? ` (${String(d.reason)})` : ''}`;
    case 'user.unban': return who(r.targetId);
    case 'enrollment.add':
    case 'enrollment.remove': return `${who(d.userId)} — matière ${who(d.subjectId)}`;
    case 'invite.create': return `${String(d.max_uses ?? '?')} utilisation(s), ${String(d.expires_in_days ?? '?')} jour(s)`;
    case 'subject.create':
    case 'level.create': return `${String(d.name ?? '')} (${String(d.code ?? '')})`;
    default: return r.targetId ? who(r.targetId) : '';
  }
}
