// CAT.2 — banque d'exercices : lecture seule de content/python (validée par `npm run content:check`).
// Les réponses attendues restent sur le serveur : seules les vues publiques (publicExercise.ts) sortent.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_CONTENT_DIR = fileURLToPath(new URL('../../../content/python', import.meta.url));

export type ExerciseType = 'qcm' | 'sortie' | 'completer' | 'code';

export interface BankTest {
  entrees: unknown[];
  sortie: unknown;
}

export interface BankExercise {
  id: string;
  /** Part du parcours (dossier de l'exercice). */
  part: string;
  /** Compétences du parcours (1 ou 2). */
  competences: string[];
  type: ExerciseType;
  difficulte: 1 | 2 | 3;
  enonce: string;
  code: string | null;
  choix: string[] | null;
  bonne: number | null;
  reponses: string[] | null;
  fonction: string | null;
  tests: BankTest[] | null;
  indices: string[];
  explication: string;
  auteur: string;
}

export interface Bank {
  cours: string;
  /** Identifiants des compétences du parcours, dans l'ordre de l'arbre (parts, puis ordre du fichier). */
  order: string[];
  exercises: BankExercise[];
  byId: Map<string, BankExercise>;
  /** Chemin du dossier content/python (pour lire la solution après soumission). */
  dir: string;
}

const TYPES: ReadonlySet<string> = new Set(['qcm', 'sortie', 'completer', 'code']);

function lireJson(chemin: string): unknown {
  return JSON.parse(readFileSync(chemin, 'utf8')) as unknown;
}

function texte(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function listeTextes(v: unknown): string[] | null {
  return Array.isArray(v) ? v.map((x) => String(x)) : null;
}

/** Transforme un JSON validé en exercice ; ignore silencieusement une entrée inexploitable. */
function versExercice(obj: Record<string, unknown>, part: string): BankExercise | null {
  const type = texte(obj.type);
  if (!TYPES.has(type) || typeof obj.id !== 'string') return null;
  const competences = Array.isArray(obj.competences) ? obj.competences.map((c) => String(c)) : [];
  if (competences.length === 0) return null;
  const difficulte = Number(obj.difficulte);
  return {
    id: obj.id,
    part,
    competences,
    type: type as ExerciseType,
    difficulte: (difficulte === 1 || difficulte === 2 || difficulte === 3 ? difficulte : 1) as 1 | 2 | 3,
    enonce: texte(obj.enonce),
    code: typeof obj.code === 'string' ? obj.code : null,
    choix: listeTextes(obj.choix),
    bonne: typeof obj.bonne === 'number' ? obj.bonne : null,
    reponses: listeTextes(obj.reponses),
    fonction: typeof obj.fonction === 'string' ? obj.fonction : null,
    tests: Array.isArray(obj.tests)
      ? (obj.tests as Array<Record<string, unknown>>).map((t) => ({ entrees: Array.isArray(t.entrees) ? t.entrees : [], sortie: t.sortie }))
      : null,
    indices: listeTextes(obj.indices) ?? [],
    explication: texte(obj.explication),
    auteur: texte(obj.auteur),
  };
}

/** Charge le parcours et tous les exercices des parts. Absence de dossier : banque vide (pas d'erreur). */
export function loadBank(dir: string = DEFAULT_CONTENT_DIR): Bank {
  const parcoursPath = join(dir, 'parcours.json');
  if (!existsSync(parcoursPath)) return { cours: '', order: [], exercises: [], byId: new Map(), dir };
  const parcours = lireJson(parcoursPath) as { cours?: string; parts?: Array<{ id: string; competences: string[] }> };
  const order: string[] = [];
  for (const part of parcours.parts ?? []) order.push(...part.competences.map(String));

  const exercises: BankExercise[] = [];
  const racineExercices = join(dir, 'exercices');
  for (const part of parcours.parts ?? []) {
    const dossier = join(racineExercices, part.id);
    if (!existsSync(dossier) || !statSync(dossier).isDirectory()) continue;
    for (const fichier of readdirSync(dossier).filter((f) => f.endsWith('.json')).sort()) {
      const obj = lireJson(join(dossier, fichier)) as Record<string, unknown>;
      const ex = versExercice(obj, part.id);
      if (ex) exercises.push(ex);
    }
  }
  const inParcours = new Set(order);
  const usable = exercises.filter((e) => e.competences.some((c) => inParcours.has(c)));
  return {
    cours: parcours.cours ?? '',
    order,
    exercises: usable,
    byId: new Map(usable.map((e) => [e.id, e])),
    dir,
  };
}

/** Compétences du parcours qui ont au moins un exercice, dans l'ordre de l'arbre. */
export function skillsWithExercises(bank: Bank): string[] {
  const avec = new Set(bank.exercises.flatMap((e) => e.competences));
  return bank.order.filter((c) => avec.has(c));
}

/** Exercices d'une compétence (dans l'ordre des fichiers). */
export function exercisesOf(bank: Bank, skill: string): BankExercise[] {
  return bank.exercises.filter((e) => e.competences.includes(skill));
}

/** Solution d'un exercice de code (affichée seulement après soumission). Null si absente. */
export function solutionOf(bank: Bank, id: string): string | null {
  const chemin = join(bank.dir, 'solutions', `${id}.py`);
  return existsSync(chemin) ? readFileSync(chemin, 'utf8') : null;
}
