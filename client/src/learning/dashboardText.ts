// DASH.1 — textes du tableau de bord (fonctions pures, testées). Une maîtrise n'est affichée que si simpleKT l'a
// estimée ; ailleurs on parle de réussite observée, avec le nombre de réponses.
import { masteryPercent } from '../auth/authText.js';

export interface DashSubject { name: string; level: string | null; ktTracked: boolean; exercises: number; solved: number; answered: number; correct: number }
export interface DashCompetency { name: string; kt: boolean; mastery: number | null; answered: number; correct: number }

/** Échéance d'un quiz par rapport à maintenant. */
export function deadlineText(q: { state: string; opensAt: string | null; closesAt: string | null }, now = new Date()): string {
  const day = 86_400_000;
  const fmt = (iso: string) => new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (q.state === 'upcoming') return q.opensAt ? `Ouvre le ${fmt(q.opensAt)}` : 'À venir';
  if (!q.closesAt) return 'Sans date limite';
  const left = new Date(q.closesAt).getTime() - now.getTime();
  if (left <= 0) return 'Clos';
  if (left < day) return `À rendre aujourd’hui (${fmt(q.closesAt)})`;
  const days = Math.floor(left / day);
  return `À rendre avant le ${fmt(q.closesAt)} (${days} jour${days > 1 ? 's' : ''})`;
}

/** Ligne de progression d'une matière. */
export function subjectProgress(s: DashSubject): string {
  // SYNC.4 — matière inscrite sans exercice publié (ex. inscription par niveau) : affichée, sans « 0/0 ».
  if (s.exercises === 0 && !s.answered) return 'pas encore d’exercice';
  const parts = [`${s.solved}/${s.exercises} exercice${s.exercises > 1 ? 's' : ''} réussi${s.solved > 1 ? 's' : ''}`];
  parts.push(s.answered ? `${s.correct} bonne${s.correct > 1 ? 's' : ''} réponse${s.correct > 1 ? 's' : ''} sur ${s.answered}` : 'aucune réponse pour le moment');
  return parts.join(' · ');
}

/** Indicateur d'une compétence : maîtrise estimée (simpleKT) ou réussite observée, jamais l'un pour l'autre. */
export function competencyLine(c: DashCompetency): { value: string; label: string } {
  if (c.kt && c.mastery !== null) return { value: masteryPercent(c.mastery), label: 'maîtrise estimée par simpleKT' };
  if (c.kt) return { value: '—', label: c.answered ? 'estimation simpleKT indisponible' : 'pas encore évaluée' };
  if (!c.answered) return { value: '—', label: 'pas encore de réponse' };
  return { value: `${c.correct}/${c.answered}`, label: 'réussite observée (pas une maîtrise prédite)' };
}

/** Compétences suivies par simpleKT, de la moins maîtrisée à la mieux maîtrisée (seulement celles estimées). */
export function weakestFirst<T extends DashCompetency>(list: T[]): T[] {
  return list.filter((c) => c.kt && c.mastery !== null).sort((a, b) => (a.mastery as number) - (b.mastery as number));
}
