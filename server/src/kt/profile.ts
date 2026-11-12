// NEXORA-KT — calcul pur du profil de maîtrise (aucune E/S).
// Seuils : lacune < 0,60 avec au moins 2 réponses ; point fort ≥ 0,80 (affichage et prompt tuteur).
// KT.5 : le profil peut être limité à un parcours (un cours du catalogue). Une compétence sans réponse
// est « non évaluée » : elle n'est jamais une lacune.

export const GAP_THRESHOLD = 0.6;
export const STRENGTH_THRESHOLD = 0.8;
/** Nombre minimal de réponses sur une compétence pour la déclarer lacune. */
export const MIN_ANSWERS_FOR_GAP = 2;
/** Nombre maximal de lacunes envoyées au tuteur (les plus faibles, noms français). */
export const MAX_GAPS_FOR_PROMPT = 5;

export interface HistoryItem {
  question: string;
  kcs: string[];
  correct: 0 | 1;
}

export interface KtSkill {
  id: string;
  name: string;
  answers: number;
  questions: number;
  success: number;
}

export interface SkillView {
  kc: string;
  name: string;
  p: number;
  /** nombre de réponses de la session sur cette compétence */
  n: number;
  /** nombre de réponses justes sur cette compétence */
  ok: number;
  /** compétence parente (regroupement « Mon profil ») ; null si aucune */
  parent: string | null;
  parentName: string | null;
}

export interface GapView {
  kc: string;
  name: string;
  p: number;
  /** CAT.2 — nombre de réponses de la session sur cette compétence (règle des 2 réponses). */
  n?: number;
}

export interface UnassessedView {
  kc: string;
  name: string;
  parent: string | null;
  parentName: string | null;
}

export interface KtProfile {
  /** compétences travaillées dans la session, de la plus faible à la plus forte */
  worked: SkillView[];
  /** travaillées, au moins MIN_ANSWERS_FOR_GAP réponses et < GAP_THRESHOLD, de la plus faible à la plus forte */
  gaps: GapView[];
  /** travaillées et ≥ STRENGTH_THRESHOLD, de la plus forte à la plus faible */
  strengths: GapView[];
  /** compétences du parcours sans aucune réponse (« À découvrir ») */
  unassessed: UnassessedView[];
}

export interface StateResponse {
  mastery: Record<string, number>;
  candidate?: number;
}

export interface AnalyseOptions {
  /** Parcours : seules les compétences de ce cours sont prises en compte. */
  parcours?: string;
  /** Cours (slug) de chaque compétence, pour appliquer le parcours. */
  courseOf?: Map<string, string | null>;
  /** Compétence parente de chaque compétence (regroupement). */
  parentOf?: Map<string, string | null>;
  /** Noms de tout le catalogue (un parent peut être hors parcours). */
  names?: Map<string, string>;
}

export function emptyProfile(): KtProfile {
  return { worked: [], gaps: [], strengths: [], unassessed: [] };
}

function inParcours(kc: string, options: AnalyseOptions): boolean {
  if (!options.parcours) return true;
  return options.courseOf?.get(kc) === options.parcours;
}

/** Compte les réponses par compétence et y associe la maîtrise renvoyée par le moteur. */
export function analyse(
  history: HistoryItem[],
  state: StateResponse,
  skills: KtSkill[],
  options: AnalyseOptions = {},
): KtProfile {
  const names = new Map([...(options.names ?? []), ...skills.map((s) => [s.id, s.name] as [string, string])]);
  const parentIds = new Set([...(options.parentOf?.values() ?? [])].filter((p): p is string => Boolean(p)));
  // Compétence sans parent : elle forme son propre groupe (pas de groupe « Autres compétences » vide).
  const parentName = (kc: string): { parent: string | null; parentName: string | null } => {
    const parent = options.parentOf?.get(kc) ?? null;
    if (!parent) return { parent: null, parentName: names.get(kc) ?? null };
    return { parent, parentName: names.get(parent) ?? null };
  };
  const counts = new Map<string, { n: number; ok: number }>();
  for (const item of history) {
    for (const kc of item.kcs) {
      if (!inParcours(kc, options)) continue;
      const c = counts.get(kc) ?? { n: 0, ok: 0 };
      c.n += 1;
      c.ok += item.correct ? 1 : 0;
      counts.set(kc, c);
    }
  }
  const worked: SkillView[] = [...counts.entries()].map(([kc, c]) => ({
    kc,
    name: names.get(kc) ?? kc,
    p: round3(state.mastery[kc] ?? 0),
    n: c.n,
    ok: c.ok,
    ...parentName(kc),
  }));
  worked.sort((a, b) => a.p - b.p);
  const pick = ({ kc, name, p, n }: SkillView): GapView => ({ kc, name, p, n });
  // Les nœuds qui regroupent d'autres compétences ne sont pas évaluables : ils ne sont pas « À découvrir ».
  const unassessed: UnassessedView[] = skills
    .filter((s) => inParcours(s.id, options) && !counts.has(s.id) && !parentIds.has(s.id))
    .map((s) => ({ kc: s.id, name: s.name, ...parentName(s.id) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  return {
    worked,
    gaps: worked.filter((s) => s.n >= MIN_ANSWERS_FOR_GAP && s.p < GAP_THRESHOLD).map(pick),
    strengths: worked.filter((s) => s.p >= STRENGTH_THRESHOLD).reverse().map(pick),
    unassessed,
  };
}

/** Bloc de prompt (au plus 5 lacunes, les plus faibles) ; null s'il n'y a rien à dire. */
export function buildPromptBlock(profile: KtProfile | null): string | null {
  if (!profile || profile.worked.length === 0) return null;
  const pct = (s: GapView) => `${s.name} (${Math.round(s.p * 100)} %)`;
  // CAT.2 — lacunes avec le nombre de réponses : la tutrice applique la règle (2 réponses, maîtrise < 60 %).
  const gapTxt = (s: GapView) => `${pct(s)}, ${s.n ?? '?'} réponse${s.n === 1 ? '' : 's'}`;
  const gaps = profile.gaps.slice(0, MAX_GAPS_FOR_PROMPT).map(gapTxt);
  const strengths = profile.strengths.slice(0, 2).map(pct);
  const lines = [
    'Profil de l\'étudiant estimé par le moteur de Knowledge Tracing.',
    gaps.length ? `Lacunes : ${gaps.join(', ')}.` : 'Lacunes : aucune détectée pour l\'instant.',
    strengths.length ? `Points forts : ${strengths.join(', ')}.` : 'Points forts : aucun pour l\'instant.',
    gaps.length
      ? 'Si la question s\'y rapporte, commence par la lacune la plus faible, explique simplement et propose un exercice court.'
      : 'Pas de lacune marquée : réponds à la question normalement.',
    'Ne cite les pourcentages que si l\'étudiant demande son niveau.',
    'Règle de lacune : au moins 2 réponses sur la compétence et une maîtrise inférieure à 60 %. Une compétence sans réponse n\'est jamais une lacune. Si l\'étudiant demande si une notion est une lacune, réponds à partir de ces données seulement.',
  ];
  return lines.join('\n');
}

export function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
