// AUTH.1 — codes d'invitation professeur : générés une fois, stockés hachés (SHA-256), à usage limité.
import { createHash, randomBytes } from 'node:crypto';

export function hashInviteCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

/** Code en clair de 32 octets aléatoires (base64url). Montré une seule fois à la création. */
export function newInviteCode(): string {
  return randomBytes(32).toString('base64url');
}

export interface InviteRow {
  expires_at: Date;
  max_uses: number;
  uses: number;
  revoked_at: Date | null;
}

export type InviteStatus = 'valid' | 'expired' | 'revoked' | 'exhausted';

/** État d'un code à l'instant `now` (fonction pure). */
export function inviteStatus(row: InviteRow, now: Date): InviteStatus {
  if (row.revoked_at) return 'revoked';
  if (row.expires_at.getTime() <= now.getTime()) return 'expired';
  if (row.uses >= row.max_uses) return 'exhausted';
  return 'valid';
}

export const INVITE_MESSAGES: Record<Exclude<InviteStatus, 'valid'>, string> = {
  expired: 'Code professeur expiré.',
  revoked: 'Code professeur révoqué.',
  exhausted: 'Code professeur déjà utilisé le nombre maximum de fois.',
};
