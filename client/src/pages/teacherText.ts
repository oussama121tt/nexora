// PH2.3 — textes du tableau de bord professeur (fonctions pures, testées dans teacherText.test.ts).
import type { TeacherStudentRow } from '../auth/accountApi.js';
import { masteryPercent } from '../auth/authText.js';

/** Colonne « Lacunes principales ». */
export function gapsText(row: TeacherStudentRow): string {
  // PH2.3 : aucune matière partagée n'est suivie par le moteur KT : aucune lacune n'est calculée.
  if (row.kt === false) return 'Pas de suivi KT pour cette matière';
  if (row.id === null && row.answers === 0) return 'Aucune activité';
  if (row.gaps === null) return 'indisponible (service KT arrêté)';
  // KT.4c : une lacune établie (au moins 2 réponses sur la compétence) s'affiche tout de suite.
  if (row.gaps.length > 0) return row.gaps.map((g) => `${g.name} (${masteryPercent(g.p)})`).join(', ');
  // Sans lacune, sous 5 réponses : aucune conclusion, message explicite au lieu de « aucune ».
  if (row.answers < 5) return 'Pas encore assez de réponses';
  return 'aucune';
}
