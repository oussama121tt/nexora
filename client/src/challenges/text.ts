// DEFI.1 — textes des pages de défis (fonctions pures, testées).
import type { ChallengeAttemptResult, ChallengeStatus, GenerationJob, Reward } from './api.js';

export const CHALLENGE_STATUS_LABELS: Record<ChallengeStatus, string> = {
  proposed: 'Proposé par l’IA — à relire', published: 'Publié', rejected: 'Refusé', archived: 'Archivé',
};

export const xpText = (n: number) => `${n} XP`;

/** Message après une correction de défi (points seulement s'ils viennent d'être gagnés). */
export function rewardText(r: ChallengeAttemptResult): string {
  if (!r.correct) {
    if (r.feedback.kind === 'code') {
      if (r.feedback.timedOut) return 'Pas encore : votre programme a dépassé le délai (boucle infinie ?).';
      // Le message d'erreur (fonction absente, erreur de syntaxe…) est montré : sans lui, l'étudiant ne peut pas corriger.
      if (r.feedback.error) return `Pas encore : votre programme ne s’exécute pas — ${r.feedback.error}`;
      return `Pas encore : ${r.feedback.passed} test${r.feedback.passed > 1 ? 's' : ''} réussi${r.feedback.passed > 1 ? 's' : ''} sur ${r.feedback.total}.`;
    }
    return 'Pas encore.';
  }
  if (!r.reward) return 'Défi réussi !';
  if (r.reward.awarded) return `Défi réussi ! +${r.reward.xp} XP (total : ${r.reward.totalXp} XP).`;
  return `Défi réussi, encore une fois. Les points ne sont gagnés qu’une fois par défi (total : ${r.reward.totalXp} XP).`;
}

export function newBadgesText(reward: Reward | null): string | null {
  if (!reward?.newBadges.length) return null;
  const names = reward.newBadges.map((b) => `« ${b.label} »`).join(', ');
  return reward.newBadges.length > 1 ? `Nouveaux badges : ${names}.` : `Nouveau badge : ${names}.`;
}

/** Avancement d'une génération, pour l'enseignant. */
export function jobText(j: GenerationJob): string {
  const head = `${j.competencyName}, niveau ${j.levelLabel}`;
  if (j.status === 'queued') return `${head} : en attente (une génération à la fois).`;
  if (j.status === 'running') return `${head} : proposition ${Math.min(j.processed + 1, j.count)} sur ${j.count} en cours avec ${j.model}… (sur CPU, plusieurs minutes par proposition)`;
  if (j.status === 'failed') return `${head} : échec (${j.error ?? 'erreur inconnue'}).`;
  const ok = j.accepted.length;
  const ko = j.rejected.length;
  return `${head} : terminé — ${ok} proposition${ok > 1 ? 's' : ''} vérifiée${ok > 1 ? 's' : ''}${ko ? `, ${ko} refusée${ko > 1 ? 's' : ''} par la vérification automatique` : ''}.`;
}

/** Valeur d'un test lisible par un enseignant (format JSON, comme les tests du serveur). */
export function testLine(fn: string, t: { inputs: unknown[]; output: unknown }): string {
  return `${fn}(${t.inputs.map((x) => JSON.stringify(x)).join(', ')}) → ${JSON.stringify(t.output)}`;
}

/** Ordinal du rang (1er, 2e…). */
export const rankText = (n: number) => (n === 1 ? '1er' : `${n}e`);
