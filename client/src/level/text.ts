// NIVEAU — libellés du choix de niveau (testés dans text.test.ts).
import type { ChooseResult, LevelOption } from './api.js';

export const YEAR_LABELS: Record<number, string> = { 1: '1ère année ING', 2: '2ème année ING', 3: '3ème année ING' };
export const SEMESTER_LABELS: Record<'S1' | 'S2', string> = { S1: 'Semestre 1', S2: 'Semestre 2' };

export function findLevel(options: LevelOption[], year: number, semester: 'S1' | 'S2'): LevelOption | null {
  return options.find((o) => o.year === year && o.semester === semester) ?? null;
}

/** Phrases montrées après un choix : uniquement ce que le serveur a fait. */
export function chooseSummary(r: ChooseResult): string[] {
  const out = [`Niveau enregistré : ${r.level.name}.`];
  if (r.added.length) out.push(`Inscrit à : ${r.added.join(', ')}.`);
  if (r.removed.length) out.push(`Retiré de : ${r.removed.join(', ')} (votre historique est conservé).`);
  if (r.kept.length) out.push(`Inscriptions de l’administration conservées : ${r.kept.join(', ')}.`);
  if (!r.added.length && !r.removed.length) out.push('Aucun changement d’inscription.');
  return out;
}

export function subjectsPreview(o: LevelOption | null): string {
  if (!o) return 'Ce niveau n’existe pas encore.';
  if (!o.subjects.length) return 'Aucune matière n’est encore rattachée à ce niveau par l’administration.';
  return `Matières : ${o.subjects.map((s) => s.name).join(', ')}.`;
}
