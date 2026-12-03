// DEFI.1 — règles de gamification : FIXES et transparentes (aucun modèle, aucune donnée inventée).
// Les points et badges sont calculés à partir des réussites enregistrées (challenge_solves).

/** Points proposés par défaut selon le niveau du défi (l'enseignant peut les modifier avant publication). */
export const DEFAULT_XP: Readonly<Record<1 | 2 | 3, number>> = { 1: 50, 2: 100, 3: 200 };

export const xpForLevel = (level: number): number => DEFAULT_XP[(level >= 1 && level <= 3 ? level : 1) as 1 | 2 | 3];

export interface SolveFact {
  challengeId: string;
  competencyId: string;
  level: number;
  attemptNo: number;
}

export interface BadgeRule {
  code: string;
  label: string;
  description: string;
  earned: (solves: readonly SolveFact[]) => boolean;
}

export const BADGES: readonly BadgeRule[] = [
  { code: 'premier-defi', label: 'Premier défi', description: 'Résoudre un premier défi.', earned: (s) => s.length >= 1 },
  { code: 'du-premier-coup', label: 'Du premier coup', description: 'Résoudre un défi à la première tentative.', earned: (s) => s.some((x) => x.attemptNo === 1) },
  { code: 'cinq-defis', label: 'Cinq défis', description: 'Résoudre 5 défis.', earned: (s) => s.length >= 5 },
  { code: 'dix-defis', label: 'Dix défis', description: 'Résoudre 10 défis.', earned: (s) => s.length >= 10 },
  { code: 'niveau-avance', label: 'Niveau avancé', description: 'Résoudre un défi de niveau 3.', earned: (s) => s.some((x) => x.level === 3) },
  { code: 'polyvalent', label: 'Polyvalent', description: 'Résoudre des défis dans 3 compétences différentes.', earned: (s) => new Set(s.map((x) => x.competencyId)).size >= 3 },
];

export const badgeByCode = new Map(BADGES.map((b) => [b.code, b]));

/** Badges mérités par l'ensemble des réussites, absents de ceux déjà obtenus. */
export function newBadges(solves: readonly SolveFact[], already: ReadonlySet<string>): string[] {
  return BADGES.filter((b) => !already.has(b.code) && b.earned(solves)).map((b) => b.code);
}

export interface LeaderRow { studentId: string; name: string; xp: number; solved: number; lastSolvedAt: Date }

/**
 * Rang « compétition » (1, 2, 2, 4) : plus de points d'abord ; à égalité de points, même rang.
 * Ordre d'affichage à égalité : le plus de défis, puis le premier à les avoir atteints, puis le nom.
 */
export function rankRows<T extends LeaderRow>(rows: readonly T[]): Array<T & { rank: number }> {
  const sorted = [...rows].sort((a, b) => b.xp - a.xp || b.solved - a.solved || a.lastSolvedAt.getTime() - b.lastSolvedAt.getTime() || a.name.localeCompare(b.name));
  let rank = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r.xp !== sorted[i - 1].xp) rank = i + 1;
    return { ...r, rank };
  });
}

/** Nom affiché dans le classement : prénom et initiale du nom (« Amira B. »), jamais l'adresse électronique. */
export function displayName(full: string): string {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Étudiant';
  if (parts.length === 1) return parts[0].slice(0, 40);
  return `${parts[0].slice(0, 40)} ${parts[parts.length - 1][0].toUpperCase()}.`;
}
