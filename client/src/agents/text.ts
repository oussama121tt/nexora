// AGENTS — textes des signaux et de la synthèse (fonctions pures, testées).
import type { AlertList, Synthesis } from './api.js';

export const AGENT_LABELS: Record<string, string> = {
  pedagogique: 'Agent pédagogique', evaluation: 'Agent d’évaluation', personnalisation: 'Agent de personnalisation', suivi: 'Agent de suivi',
};

/** Règles appliquées, dites en clair (affichées au-dessus des signaux). */
export function rulesText(p: AlertList['rules']['parameters']): string[] {
  return [
    `Échecs répétés : ${p.echecsRepetes.consecutive} premières réponses incorrectes de suite sur une même compétence.`,
    `Baisse des résultats : réussite des ${p.baisse.window} dernières premières réponses d’une matière inférieure d’au moins ${Math.round(p.baisse.drop * 100)} points à celle des ${p.baisse.window} précédentes.`,
    `Inactivité : aucune réponse dans la matière depuis ${p.inactivite.days} jours (étudiant qui avait déjà répondu).`,
  ];
}

export const SIGNAL_NOTICE = 'Signaux fondés sur des règles fixes, à partir des réponses réellement enregistrées. Ce ne sont pas des prédictions : aucun modèle de risque n’a été entraîné ni évalué.';

/** Synthèse de la semaine, en phrases (étudiant). */
export function synthesisLines(s: Synthesis): string[] {
  if (!s.answers) return [`Aucune réponse ces ${s.days} derniers jours.`, ...s.inactiveSubjects.map((x) => `Pas d’activité récente en « ${x} ».`)];
  const lines = [`${s.answers} réponse${s.answers > 1 ? 's' : ''} sur ${s.activeDays} jour${s.activeDays > 1 ? 's' : ''} ces ${s.days} derniers jours.`];
  if (s.firstAnswers) lines.push(`Premières réponses justes : ${s.firstCorrect}/${s.firstAnswers}.`);
  for (const r of s.toReview) lines.push(`À revoir : « ${r.competency} » (${r.subject}) — plusieurs premières réponses incorrectes de suite.`);
  return lines;
}

/** Avancement d'une proposition d'exercices par l'IA. */
export function aiJobText(j: { competencyName: string; kind: 'qcm' | 'code'; levelLabel: string; status: string; processed: number; count: number; accepted: string[]; rejected: unknown[]; quizId: string | null; model: string; error: string | null }): string {
  const what = j.kind === 'qcm' ? 'QCM' : 'exercice de programmation';
  const head = `${j.competencyName}, ${what}, niveau ${j.levelLabel}`;
  if (j.status === 'queued') return `${head} : en attente (une génération à la fois).`;
  if (j.status === 'running') return `${head} : proposition ${Math.min(j.processed + 1, j.count)} sur ${j.count} en cours avec ${j.model}…`;
  if (j.status === 'failed') return `${head} : échec (${j.error ?? 'erreur inconnue'}).`;
  const ok = j.accepted.length;
  return `${head} : ${ok} brouillon${ok > 1 ? 's' : ''} ajouté${ok > 1 ? 's' : ''} à la banque${j.rejected.length ? `, ${j.rejected.length} proposition${j.rejected.length > 1 ? 's' : ''} refusée${j.rejected.length > 1 ? 's' : ''}` : ''}${j.quizId ? ' ; quiz brouillon créé (onglet Quiz)' : ''}.`;
}
