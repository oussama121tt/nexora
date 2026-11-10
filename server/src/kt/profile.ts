// NEXORA-KT — calcul pur du profil de maîtrise (aucune E/S).
// Seuils : lacune < 0,60 ; point fort ≥ 0,80 (affichage et prompt tuteur).

export const GAP_THRESHOLD = 0.6;
export const STRENGTH_THRESHOLD = 0.8;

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
}

export interface GapView {
  kc: string;
  name: string;
  p: number;
}

export interface KtProfile {
  /** compétences travaillées dans la session, de la plus faible à la plus forte */
  worked: SkillView[];
  /** travaillées et < GAP_THRESHOLD, de la plus faible à la plus forte */
  gaps: GapView[];
  /** travaillées et ≥ STRENGTH_THRESHOLD, de la plus forte à la plus faible */
  strengths: GapView[];
}

export interface StateResponse {
  mastery: Record<string, number>;
  candidate?: number;
}

export function emptyProfile(): KtProfile {
  return { worked: [], gaps: [], strengths: [] };
}

/** Compte les réponses par compétence et y associe la maîtrise renvoyée par le moteur. */
export function analyse(history: HistoryItem[], state: StateResponse, skills: KtSkill[]): KtProfile {
  const names = new Map(skills.map((s) => [s.id, s.name]));
  const counts = new Map<string, { n: number; ok: number }>();
  for (const item of history) {
    for (const kc of item.kcs) {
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
  }));
  worked.sort((a, b) => a.p - b.p);
  const pick = ({ kc, name, p }: SkillView): GapView => ({ kc, name, p });
  return {
    worked,
    gaps: worked.filter((s) => s.p < GAP_THRESHOLD).map(pick),
    strengths: worked.filter((s) => s.p >= STRENGTH_THRESHOLD).reverse().map(pick),
  };
}

/** Bloc de prompt (5 lignes) ; null s'il n'y a rien à dire. */
export function buildPromptBlock(profile: KtProfile | null): string | null {
  if (!profile || profile.worked.length === 0) return null;
  const pct = (s: GapView) => `${s.name} (${Math.round(s.p * 100)} %)`;
  const gaps = profile.gaps.slice(0, 2).map(pct);
  const strengths = profile.strengths.slice(0, 2).map(pct);
  const lines = [
    'Profil de l\'étudiant estimé par le moteur de Knowledge Tracing.',
    gaps.length ? `Lacunes : ${gaps.join(', ')}.` : 'Lacunes : aucune détectée pour l\'instant.',
    strengths.length ? `Points forts : ${strengths.join(', ')}.` : 'Points forts : aucun pour l\'instant.',
    gaps.length
      ? 'Si la question s\'y rapporte, commence par la lacune la plus faible, explique simplement et propose un exercice court.'
      : 'Pas de lacune marquée : réponds à la question normalement.',
    'Ne cite les pourcentages que si l\'étudiant demande son niveau.',
  ];
  return lines.join('\n');
}

export function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}
