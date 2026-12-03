// EX.1 — textes de l'espace Exercices (fonctions pures, testées dans text.test.ts).
import { masteryPercent } from '../auth/authText.js';
import type { AttemptResult, CompetencySummary, ExerciseStatus, ExerciseType } from './api.js';

export const TYPE_LABELS: Record<ExerciseType, string> = {
  qcm: 'QCM',
  sortie: 'Prédire la sortie',
  completer: 'Compléter le code',
  code: 'Programmer',
};

export const STATUS_LABELS: Record<ExerciseStatus, string> = {
  todo: 'À faire',
  success: 'Réussi',
  retry: 'À revoir',
};

export function difficultyLabel(d: number): string {
  return d <= 1 ? 'Facile' : d === 2 ? 'Moyen' : 'Difficile';
}

/**
 * Indicateur d'une compétence : maîtrise estimée par simpleKT si la compétence est reliée au modèle,
 * sinon taux de réussite (jamais appelé « maîtrise »).
 */
export function competencyIndicator(c: CompetencySummary, kt: 'ok' | 'unavailable' | 'not_tracked'): string {
  if (c.kt) {
    if (kt === 'unavailable') return 'Maîtrise indisponible pour le moment';
    return c.mastery === null ? 'Maîtrise : pas encore évaluée' : `Maîtrise estimée : ${masteryPercent(c.mastery)}`;
  }
  if (c.answered === 0) return 'Réussite : aucune réponse';
  return `Réussite : ${c.correct} / ${c.answered} première${c.answered > 1 ? 's' : ''} réponse${c.answered > 1 ? 's' : ''}`;
}

/** Retour après une réponse (sans jamais dévoiler la solution). */
export function feedbackText(r: AttemptResult): string {
  if (r.feedback.kind === 'code') {
    const f = r.feedback;
    if (r.correct) return `Bonne réponse : les ${f.total} tests passent.`;
    if (f.timedOut) return 'Temps dépassé : votre programme ne s’arrête pas (boucle infinie ?).';
    if (f.error) return `Votre code ne s’exécute pas : ${f.error}`;
    return `Réponse incorrecte : ${f.passed} test${f.passed > 1 ? 's' : ''} réussi${f.passed > 1 ? 's' : ''} sur ${f.total}.`;
  }
  if (r.correct) return 'Bonne réponse.';
  if (r.feedback.kind === 'sortie' && r.feedback.firstDifferentLine) {
    return `Réponse incorrecte : la sortie diffère à partir de la ligne ${r.feedback.firstDifferentLine}.`;
  }
  return 'Réponse incorrecte.';
}

/** Ligne de suivi de maîtrise après une réponse. */
export function masteryLines(r: AttemptResult): string[] {
  switch (r.kt.status) {
    case 'updated':
      return r.kt.competencies.map((c) =>
        c.before === null
          ? `${c.name} : maîtrise estimée ${masteryPercent(c.after)} (première évaluation)`
          : `${c.name} : maîtrise estimée ${masteryPercent(c.before)} → ${masteryPercent(c.after)}`);
    case 'not_counted':
      return ['Seule votre première réponse à un exercice compte pour le suivi de maîtrise : celle-ci est enregistrée dans votre historique.'];
    case 'unavailable':
      return ['Réponse enregistrée. Le suivi de maîtrise est indisponible pour le moment : il sera mis à jour automatiquement.'];
    case 'not_tracked':
      return ['Cette matière n’a pas de suivi de maîtrise : votre réponse compte dans vos statistiques de réussite.'];
  }
}

/** Code avec le trou mis en évidence (rendu en texte, jamais en HTML). */
export function splitBlank(code: string): [string, string] {
  const i = code.indexOf('___');
  return i < 0 ? [code, ''] : [code.slice(0, i), code.slice(i + 3)];
}

/** Détail d'un exercice de programmation : premier test échoué (les autres restent cachés). */
export function codeFailureLines(f: Extract<AttemptResult['feedback'], { kind: 'code' }>): string[] {
  const x = f.firstFailure;
  if (!x || f.error) return [];
  const lines = [`Test : ${x.call}`, `Attendu : ${x.expected}`];
  if (x.error) lines.push(`Erreur : ${x.error}`);
  else lines.push(`Obtenu : ${x.got ?? '—'}`);
  return lines;
}

/** Tabulation dans l'éditeur de code : 4 espaces insérés à la position du curseur. */
export function insertIndent(value: string, start: number, end: number): { value: string; cursor: number } {
  return { value: value.slice(0, start) + '    ' + value.slice(end), cursor: start + 4 };
}
