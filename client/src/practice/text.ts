// ENTRAÎNEMENT — textes de la page /entrainement (fonctions pures, testées dans text.test.ts).
import type { CodeFeedback, PracticeQuestion, PracticeTest, PracticeTestSummary, QuestionType } from './api.js';

export const DIFFICULTY_LABELS: Record<1 | 2 | 3, string> = { 1: 'Facile', 2: 'Moyen', 3: 'Difficile' };
export const TYPE_LABELS: Record<QuestionType, string> = { qcm: 'QCM', completer: 'Réponse courte', code: 'Exercice de code Python' };

export function statusText(t: Pick<PracticeTestSummary, 'status' | 'score' | 'questions' | 'count' | 'error'>): string {
  switch (t.status) {
    case 'generating': return 'En préparation…';
    case 'ready': return `Prêt : ${t.questions ?? t.count} question${(t.questions ?? t.count) > 1 ? 's' : ''}`;
    case 'failed': return `Échec : ${t.error ?? 'raison inconnue'}`;
    case 'submitted': return `Corrigé : ${t.score ?? 0}/${t.questions ?? t.count}`;
  }
}

/** Ligne sous le titre d'un test : type, niveau, questions gardées sur demandées (contrôles du serveur). */
export function testMeta(t: PracticeTest): string {
  const parts = [t.questionType ? TYPE_LABELS[t.questionType] : t.kind, DIFFICULTY_LABELS[t.difficulty]];
  if (t.generation.accepted !== null && t.generation.accepted < t.generation.asked) parts.push(`${t.generation.accepted} question(s) sur ${t.generation.asked} demandées (les autres n’ont pas passé les contrôles)`);
  if (t.focus) parts.push(`reprend ${t.focus} passage(s) raté(s) au test précédent`);
  if (t.generation.model) parts.push(`généré par ${t.generation.model}`);
  return parts.join(' · ');
}

/** Ce qui sera généré, avant de lancer : les « exercices » dépendent du cours (Python ou non). */
export function kindHint(kind: 'qcm' | 'exercices', codeExercises: boolean): string {
  if (kind === 'qcm') return 'Questions à choix multiple, tirées des passages de votre cours.';
  return codeExercises
    ? 'Cours Python : exercices de code (votre fonction est exécutée contre des tests). Autres cours : réponses courtes.'
    : 'Réponses courtes (un mot ou une expression du cours). La correction du code Python est désactivée sur ce serveur.';
}

/** Explication d'une réponse corrigée : ce qui a été répondu, la bonne réponse, et pourquoi. */
export function correctionLines(q: PracticeQuestion): string[] {
  const out: string[] = [];
  if (q.type === 'code') {
    const f = q.feedback as CodeFeedback | null | undefined;
    if (!q.given) out.push('Aucun code envoyé.');
    else if (f && f.kind === 'code') {
      out.push(`Tests réussis : ${f.passed}/${f.total}.`);
      if (f.timedOut) out.push('Temps dépassé (boucle infinie ?).');
      else if (f.error) out.push(`Erreur : ${f.error}`);
      else if (f.firstFailure) out.push(`Premier test échoué : ${f.firstFailure.call} → attendu ${f.firstFailure.expected}, obtenu ${f.firstFailure.got ?? f.firstFailure.error ?? '?'}.`);
    }
    return out;
  }
  out.push(q.given ? `Votre réponse : ${q.given}` : 'Pas de réponse.');
  if (!q.correct && q.expected) out.push(`Bonne réponse : ${q.expected}`);
  return out;
}

export function scoreLine(score: number, total: number): string {
  const ratio = total ? score / total : 0;
  const tone = ratio === 1 ? 'Tout juste !' : ratio >= 0.6 ? 'Bien.' : 'À retravailler.';
  return `${score}/${total} — ${tone}`;
}

/** Lien vers la tutrice pour une question corrigée (le serveur recharge le contexte, propriétaire seulement). */
export const tutorUrl = (questionId: string) => `/?entrainement=${encodeURIComponent(questionId)}`;
