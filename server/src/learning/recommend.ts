// REC.1 — recommandation d'exercices, déterministe et explicable (aucun modèle appris, aucune donnée inventée).
// Pour chaque exercice publié non encore réussi :
//   besoin    = 1 − maîtrise estimée par simpleKT (compétence suivie par le modèle),
//               sinon 1 − taux de réussite observé (au moins 2 réponses), sinon 0,5 (aucune donnée) ;
//   adéquation = 1 − |difficulté − difficulté visée| / 2, la difficulté visée suivant le niveau estimé
//               (< 40 % → 1, < 70 % → 2, sinon 3) ;
//   score     = besoin × adéquation, + 0,1 si l'exercice n'a jamais été tenté.
// La compétence retenue est celle qui a le plus grand besoin. Chaque recommandation porte sa justification.
export interface RecCompetency {
  id: string; name: string; kt: boolean; mastery: number | null; answered: number; correct: number;
  /** AGENTS — position dans le parcours (sort_order) et matière : sert à la règle des prérequis. */
  order?: number | null; subjectId?: string | null;
}
export interface RecExercise { id: string; statement: string; difficulty: number; competencyIds: string[]; status: string; attempts: number }
export interface Recommendation { exerciseId: string; statement: string; score: number; competency: string; competencyId?: string; reason: string; blockedBy?: string }

/** AGENTS — règles de l'agent de personnalisation (choix documentés, pas des paramètres appris). */
export const PERSONALISATION_RULES = {
  /** Une compétence est « fragile » sous ce niveau (maîtrise simpleKT ou réussite observée, au moins 2 réponses). */
  fragile: 0.4,
  /**
   * Prérequis : une recommandation dont une compétence PLUS TÔT dans le parcours est fragile passe APRÈS toutes celles
   * qui n'ont pas ce problème (ordre, pas simple pénalité : constaté le 26/11, « Itérateurs » restait en tête avec
   * un score divisé par 2 alors que « Entiers » était fragile).
   */
  prerequisiteLast: true,
  /** Exercice tenté au moins ce nombre de fois sans succès : plus recommandé (autre exercice de la compétence). */
  maxFailedAttempts: 3,
} as const;

const pct = (p: number) => `${Math.round(p * 100)} %`;

export function competencyNeed(c: RecCompetency): { need: number; level: number | null; reason: string } {
  if (c.kt && c.mastery !== null) return { need: 1 - c.mastery, level: c.mastery, reason: `maîtrise estimée par simpleKT de « ${c.name} » : ${pct(c.mastery)}` };
  if (c.answered >= 2) {
    const rate = c.correct / c.answered;
    return { need: 1 - rate, level: rate, reason: `réussite observée en « ${c.name} » : ${c.correct}/${c.answered}` };
  }
  return { need: 0.5, level: null, reason: `« ${c.name} » pas encore évaluée` };
}

export function targetDifficulty(level: number | null): number {
  if (level === null) return 1;
  return level < 0.4 ? 1 : level < 0.7 ? 2 : 3;
}

/** Niveau observé d'une compétence (null : pas assez de données). */
function levelOf(c: RecCompetency): number | null {
  if (c.kt && c.mastery !== null) return c.mastery;
  return c.answered >= 2 ? c.correct / c.answered : null;
}

/**
 * Recommandations (agent de personnalisation, règles déterministes) :
 *   besoin × adéquation (+ nouveauté), puis
 *   - prérequis : si une compétence plus tôt dans le parcours de la même matière est fragile, la recommandation passe
 *     après toutes les autres et la raison le dit (le catalogue ne contient pas de prérequis explicites : l'ordre du
 *     parcours en tient lieu) ;
 *   - pas de répétition : un exercice tenté 3 fois sans succès n'est plus proposé, et une compétence n'apparaît
 *     qu'une fois dans la liste tant que d'autres compétences ont des exercices à proposer.
 */
export function recommend(exercises: RecExercise[], competencies: RecCompetency[], limit = 3): Recommendation[] {
  const byId = new Map(competencies.map((c) => [c.id, c]));
  const R = PERSONALISATION_RULES;
  const out: Recommendation[] = [];
  for (const x of exercises) {
    if (x.status === 'success') continue;
    if (x.status === 'retry' && x.attempts >= R.maxFailedAttempts) continue;
    const needs = x.competencyIds.flatMap((id) => { const c = byId.get(id); return c ? [{ c, ...competencyNeed(c) }] : []; });
    if (!needs.length) continue;
    const top = needs.reduce((a, b) => (b.need > a.need ? b : a));
    const target = targetDifficulty(top.level);
    const fit = 1 - Math.abs(x.difficulty - target) / 2;
    const fresh = x.attempts === 0 ? 0.1 : 0;
    let score = top.need * fit + fresh;
    let prereq = '';
    let blockedBy: string | undefined;
    if (top.c.order !== undefined && top.c.order !== null) {
      const earlier = competencies
        .filter((c) => c.id !== top.c.id && c.subjectId === top.c.subjectId && c.order !== undefined && c.order !== null && c.order < top.c.order!)
        .filter((c) => { const l = levelOf(c); return l !== null && l < R.fragile; })
        .sort((a, b) => (a.order! - b.order!));
      if (earlier.length) {
        blockedBy = earlier[0].name;
        prereq = ` ; prérequis fragile plus tôt dans le parcours : « ${earlier[0].name} » (à consolider d’abord)`;
      }
    }
    score = Math.round(score * 1000) / 1000;
    const diff = x.difficulty === target ? `difficulté ${x.difficulty} adaptée à ce niveau` : `difficulté ${x.difficulty} (visée : ${target})`;
    const retry = x.status === 'retry' ? ' ; exercice déjà tenté sans succès' : '';
    out.push({ exerciseId: x.id, statement: x.statement, score, competency: top.c.name, competencyId: top.c.id, reason: `${top.reason[0].toUpperCase()}${top.reason.slice(1)} ; ${diff}${retry}${prereq}.`, ...(blockedBy ? { blockedBy } : {}) });
  }
  // Sans prérequis fragile d'abord ; puis score décroissant.
  const sorted = out.sort((a, b) => Number(Boolean(a.blockedBy)) - Number(Boolean(b.blockedBy)) || b.score - a.score || a.statement.localeCompare(b.statement));
  // Une compétence par recommandation d'abord ; ensuite seulement, compléter avec les meilleurs restants.
  const picked: Recommendation[] = [];
  const seen = new Set<string>();
  for (const r of sorted) if (picked.length < limit && !seen.has(r.competencyId ?? r.competency)) { picked.push(r); seen.add(r.competencyId ?? r.competency); }
  for (const r of sorted) if (picked.length < limit && !picked.includes(r)) picked.push(r);
  return picked;
}
