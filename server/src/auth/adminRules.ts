// AUTH.1 — protections de l'administrateur (fonctions pures).
import type { Role } from './roles.js';
import { isRole } from './roles.js';

/** Un admin ne peut pas retirer son propre rôle admin. */
export function checkRoleChange(actorId: string, targetId: string, newRole: unknown): { ok: true; role: Role } | { ok: false; error: string } {
  if (!isRole(newRole)) return { ok: false, error: 'rôle inconnu (student, teacher ou admin)' };
  if (actorId === targetId && newRole !== 'admin') return { ok: false, error: 'un administrateur ne peut pas retirer son propre rôle admin' };
  return { ok: true, role: newRole };
}

/** Un admin ne peut pas se bloquer lui-même. */
export function checkBan(actorId: string, targetId: string): { ok: true } | { ok: false; error: string } {
  if (actorId === targetId) return { ok: false, error: 'un administrateur ne peut pas se bloquer lui-même' };
  return { ok: true };
}
