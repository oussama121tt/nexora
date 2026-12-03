// Vue d'ensemble d'un étudiant, partagée par GET /api/exercises et GET /api/me/dashboard (mêmes chiffres partout).
// Maîtrise : estimée par simpleKT, et seulement pour les compétences reliées à une compétence du modèle entraîné
// (kt_skill_id). Ailleurs : statistiques de réussite observées, jamais présentées comme une maîtrise.
import type { Sql } from '../db/pool.js';
import type { KtHistoryStore } from '../kt/historyStore.js';
import type { KtClient } from '../kt/ktClient.js';
import { profileFor } from '../kt/profileFor.js';
import type { CatalogueSource } from '../kt/catalogue.js';
import { attemptSummaries, competenciesOf, competencyStats, listVisible, studentIdFor, type ListFilters, type Viewer } from './repo.js';
import { recommend, type Recommendation } from './recommend.js';

export interface OverviewDeps { sql: Sql; store: KtHistoryStore; client: KtClient; catalogue?: CatalogueSource }

export interface OverviewCompetency {
  id: string; name: string; group: string | null; subjectId: string | null;
  /** Reliée au modèle simpleKT entraîné (sinon : statistiques observées seulement). */
  kt: boolean;
  /** Probabilité de maîtrise estimée par simpleKT ; null hors KT, sans réponse comptée, ou service indisponible. */
  mastery: number | null;
  answered: number; correct: number;
  /** Position dans le parcours (règle des prérequis de l'agent de personnalisation). */
  order: number | null;
}

export interface OverviewExercise {
  id: string; code: string; subject: { id: string; name: string }; type: string; difficulty: number; statement: string;
  competencyIds: string[]; status: 'todo' | 'success' | 'retry'; attempts: number;
}

export interface Overview {
  kt: 'ok' | 'unavailable' | 'not_tracked';
  competencies: OverviewCompetency[];
  exercises: OverviewExercise[];
  recommendations: Recommendation[];
}

const STATUS = (s: { attempts: number; solved: boolean } | undefined) => (!s ? 'todo' : s.solved ? 'success' : 'retry') as OverviewExercise['status'];

export async function exerciseOverview(deps: OverviewDeps, v: Viewer, filters: ListFilters = {}): Promise<Overview> {
  const { sql } = deps;
  const rows = await listVisible(sql, v, filters);
  const ids = rows.map((r) => r.id);
  const studentId = await studentIdFor(sql, v.key);
  const [comps, summaries, stats] = await Promise.all([competenciesOf(sql, ids), attemptSummaries(sql, studentId, ids), competencyStats(sql, studentId)]);

  let mastery: Record<string, number> | null = null;
  let kt: Overview['kt'] = 'not_tracked';
  const ktIds = new Set([...comps.values()].flat().flatMap((c) => (c.ktSkillId ? [c.ktSkillId] : [])));
  if (ktIds.size > 0 && v.role === 'student') {
    try {
      const profile = await profileFor(v.key, deps.store, deps.client, deps.catalogue);
      mastery = Object.fromEntries(profile.worked.filter((w) => ktIds.has(w.kc)).map((w) => [w.kc, w.p]));
      kt = 'ok';
    } catch {
      kt = 'unavailable';
    }
  }

  const subjectOf = new Map<string, string>();
  for (const x of rows) for (const c of comps.get(x.id) ?? []) if (!subjectOf.has(c.id)) subjectOf.set(c.id, x.subject_id);
  const competencies = new Map<string, OverviewCompetency>();
  for (const list of comps.values()) {
    for (const c of list) {
      if (competencies.has(c.id)) continue;
      const st = stats.find((s) => s.competency_id === c.id);
      competencies.set(c.id, {
        id: c.id, name: c.name, group: c.group, subjectId: subjectOf.get(c.id) ?? null, kt: Boolean(c.ktSkillId),
        mastery: c.ktSkillId && mastery ? (mastery[c.ktSkillId] ?? null) : null,
        answered: st?.answered ?? 0, correct: st?.correct ?? 0, order: c.order ?? null,
      });
    }
  }
  const exercises: OverviewExercise[] = rows.map((x) => ({
    id: x.id, code: x.code, subject: { id: x.subject_id, name: x.subject_name }, type: x.type, difficulty: x.difficulty,
    statement: x.statement, competencyIds: (comps.get(x.id) ?? []).map((c) => c.id),
    status: STATUS(summaries.get(x.id)), attempts: summaries.get(x.id)?.attempts ?? 0,
  }));
  const list = [...competencies.values()];
  return { kt, competencies: list, exercises, recommendations: v.role === 'student' ? recommend(exercises, list, 3) : [] };
}
