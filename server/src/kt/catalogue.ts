// KT.4b/KT.5 — catalogue de compétences du moteur actif : noms français, cours, parents, et parcours affiché.
// Le moteur (ml/nexora-kt-simplekt) répond avec les identifiants de son modèle ; la base (table skills)
// donne le nom français, le cours (slug PTADisc) et la compétence parente de chacun.
// Sans base ou sans catalogue chargé, le profil reste calculé avec les noms du moteur, sans parcours.
import type { Sql } from '../db/pool.js';
import type { AnalyseOptions, KtSkill } from './profile.js';

/** Parcours affiché (KT.5) : constante unique, slug de cours du catalogue gi-v1. */
export const PARCOURS_SLUG = 'Python_programming';
/** Catalogue par défaut (KT_CATALOG) : Génie Informatique v1. */
export const DEFAULT_KT_CATALOG = 'gi-v1';
/** Durée de vie du cache du catalogue (il change seulement au seed). */
const CACHE_MS = 5 * 60 * 1000;

export interface CatalogueIndex {
  catalog: string;
  /** Parcours appliqué à ce catalogue (null : pas de parcours, ex. assist09). */
  parcours: string | null;
  /** identifiant du moteur -> nom français */
  names: Map<string, string>;
  /** identifiant du moteur -> slug du cours (null si hors PTADisc) */
  courseOf: Map<string, string | null>;
  /** identifiant du moteur -> identifiant de la compétence parente */
  parentOf: Map<string, string | null>;
  /** identifiant du moteur -> nom français du cours (CAT.1) */
  courseFr: Map<string, string | null>;
}

interface CatalogueRow {
  id: string;
  model_id: string | null;
  name: string;
  course_slug: string | null;
  course_fr: string | null;
  parent_model_id: string | null;
}

/** Charge le catalogue d'une version. Les identifiants du moteur sont model_id (ou id, pour assist09). */
export async function loadCatalogueIndex(sql: Sql, catalog: string): Promise<CatalogueIndex> {
  const rows = await sql<CatalogueRow[]>`
    select id, model_id, name, course_slug, course_fr, parent_model_id
    from skills where catalog_version = ${catalog}`;
  const index: CatalogueIndex = {
    catalog,
    parcours: catalog === DEFAULT_KT_CATALOG ? PARCOURS_SLUG : null,
    names: new Map(),
    courseOf: new Map(),
    parentOf: new Map(),
    courseFr: new Map(),
  };
  for (const r of rows) {
    const kc = r.model_id ?? r.id;
    index.names.set(kc, r.name);
    index.courseOf.set(kc, r.course_slug);
    index.courseFr.set(kc, r.course_fr);
    index.parentOf.set(kc, r.parent_model_id);
  }
  // KT.4c : noms des compétences parentes absentes du catalogue (jamais des compétences évaluées).
  const concepts = await sql<{ concept_id: string; name: string }[]>`
    select concept_id, name from kt_concepts where catalog_version = ${catalog}`;
  for (const c of concepts) {
    if (!index.names.has(c.concept_id)) index.names.set(c.concept_id, c.name);
  }
  return index;
}

export interface CatalogueSource {
  /** Catalogue actif, ou null si indisponible (base absente, erreur, catalogue vide). */
  index(): Promise<CatalogueIndex | null>;
}

/** Catalogue lu dans Postgres, mis en cache. Une erreur de base n'est jamais propagée ici. */
export class DbCatalogueSource implements CatalogueSource {
  private cached: { at: number; index: CatalogueIndex } | null = null;

  constructor(
    private readonly sql: Sql | null,
    private readonly catalog: string,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async index(): Promise<CatalogueIndex | null> {
    if (this.cached && this.now() - this.cached.at < CACHE_MS) return this.cached.index;
    if (!this.sql) return null;
    try {
      const index = await loadCatalogueIndex(this.sql, this.catalog);
      if (index.names.size === 0) return null; // catalogue pas encore semé
      this.cached = { at: this.now(), index };
      return index;
    } catch {
      return null; // base indisponible : le profil reste utilisable, sans noms français ni parcours
    }
  }
}

const CJK = /[㐀-鿿豈-﫿]/;

/**
 * Noms français (quand ils existent) à la place des noms du moteur. Les identifiants ne changent pas.
 * Sans catalogue, un nom en chinois n'est jamais exposé : « Compétence <id> » à la place (CAT.1).
 */
export function applyCatalogue(skills: KtSkill[], index: CatalogueIndex | null): KtSkill[] {
  if (!index) return skills.map((s) => ({ ...s, name: CJK.test(s.name) ? `Compétence ${s.id}` : s.name }));
  return skills.map((s) => ({ ...s, name: index.names.get(s.id) ?? (CJK.test(s.name) ? `Compétence ${s.id}` : s.name) }));
}

/** Compétence telle que renvoyée à l'API : ni nom ni cours en chinois (CAT.1). */
export interface PublicSkill {
  id: string;
  name: string;
  answers: number;
  questions: number;
  success: number;
  course_slug: string | null;
  course_fr: string | null;
}

/** Liste publique des compétences du parcours : le champ « course » du moteur (chinois) n'est jamais renvoyé. */
export function publicSkills(skills: Array<KtSkill & { course?: unknown }>, index: CatalogueIndex | null): PublicSkill[] {
  return applyCatalogue(skills, index).map((s) => ({
    id: s.id,
    name: s.name,
    answers: s.answers,
    questions: s.questions,
    success: s.success,
    course_slug: index?.courseOf.get(s.id) ?? null,
    course_fr: index?.courseFr.get(s.id) ?? null,
  }));
}

/** Options d'analyse : parcours, cours et parents. Vides sans catalogue. */
export function analyseOptions(index: CatalogueIndex | null): AnalyseOptions {
  if (!index) return {};
  return {
    parcours: index.parcours ?? undefined,
    courseOf: index.courseOf,
    parentOf: index.parentOf,
    names: index.names,
  };
}
