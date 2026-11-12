// CAT.2 — enregistrement d'une réponse dans le modèle KT (1 ou 2 compétences). Partagé par
// POST /api/kt/answer et POST /api/exercises/submit : même idempotence (submission_id) et mêmes erreurs.
import type { KtClient, KtMeta } from './ktClient.js';
import type { KtHistoryStore } from './historyStore.js';
import { analyse, type HistoryItem, type KtSkill } from './profile.js';
import { analyseOptions, applyCatalogue, type CatalogueIndex, type CatalogueSource } from './catalogue.js';

export class UnknownSkillError extends Error {
  constructor(readonly kc: string) {
    super('compétence inconnue');
    this.name = 'UnknownSkillError';
  }
}

/** KT.5 : compétences ouvertes à l'étudiant = celles du parcours (tout le catalogue sans parcours). */
export function inScope(meta: KtMeta, index: CatalogueIndex | null): KtSkill[] {
  const skills = applyCatalogue(meta.skills, index);
  if (!index?.parcours) return skills;
  return skills.filter((s) => index.courseOf.get(s.id) === index.parcours);
}

export function skillsById(meta: KtMeta, index: CatalogueIndex | null = null): Map<string, KtSkill> {
  return new Map(inScope(meta, index).map((s) => [s.id, s]));
}

export interface RecordAnswerDeps {
  client: KtClient;
  store: KtHistoryStore;
  catalogue?: CatalogueSource;
}

export interface RecordAnswerInput {
  /** 1 ou 2 compétences (distinctes) de la question. */
  kcs: string[];
  correct: boolean;
  submissionId: string;
  /** Identifiant de la question (exercice) ; vide pour une réponse hors exercice. */
  question?: string;
}

export interface RecordAnswerResult {
  created: boolean;
  worked: ReturnType<typeof analyse>['worked'];
  gaps: ReturnType<typeof analyse>['gaps'];
  candidate: { kc: string; name: string; p: number | null };
}

/** Ajoute la réponse à l'historique de la session, recalcule le profil et le renvoie. */
export async function recordAnswer(deps: RecordAnswerDeps, sid: string, input: RecordAnswerInput): Promise<RecordAnswerResult> {
  const kcs = [...new Set(input.kcs)];
  const meta = await deps.client.meta();
  const index = (await deps.catalogue?.index()) ?? null;
  const skills = skillsById(meta, index);
  for (const kc of kcs) if (!skills.has(kc)) throw new UnknownSkillError(kc);

  const question = input.question ?? '';
  const answer: HistoryItem = { question, kcs, correct: input.correct ? 1 : 0 };
  const outcome = await deps.store.withAnswer(sid, answer, input.submissionId);
  const history = outcome.history;
  const st = await deps.client.stateFor(history, kcs, question);
  const profile = analyse(history, st, [...skills.values()], analyseOptions(index));
  deps.store.commit(sid, history, profile, input.submissionId);
  return {
    created: outcome.created,
    worked: profile.worked,
    gaps: profile.gaps,
    candidate: { kc: kcs[0], name: skills.get(kcs[0])!.name, p: st.candidate ?? null },
  };
}
