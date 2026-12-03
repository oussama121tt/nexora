// EX.1 — formats des exercices. Deux formes :
//   1) le fichier de contenu (content/python/exercices/**/<id>.json, docs/CONTENU.md), importé par db:seed-exercises ;
//   2) la ligne en base (table exercises) : ce que voit l'étudiant (content) et le SECRET de correction (answer).
import { z } from 'zod';

export const EXERCISE_TYPES = ['qcm', 'sortie', 'completer', 'code'] as const;
export type ExerciseType = (typeof EXERCISE_TYPES)[number];

/** Types corrigés automatiquement dans la livraison 1 (le type « code » arrive en livraison 4). */
export const AUTO_GRADED_TYPES: readonly ExerciseType[] = ['qcm', 'sortie', 'completer'];

const text = (max: number) => z.string().trim().min(1).max(max);

/** Fichier de contenu (docs/CONTENU.md). Les champs propres à un type sont refusés sur un autre type. */
const base = {
  id: z.string().regex(/^python\.[a-z0-9-]+\.\d{3}$/),
  competences: z.array(z.string().regex(/^\d{1,24}$/)).min(1).max(2),
  difficulte: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  enonce: text(4000),
  indices: z.array(text(1000)).max(10),
  explication: text(4000),
  auteur: text(160),
  /** Facultatif : « brouillon » = importé non publié (relecture par un enseignant avant publication). */
  statut: z.enum(['brouillon', 'publie']).optional(),
};
export const contentExerciseSchema = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('qcm'), choix: z.array(text(500)).min(2).max(6), bonne: z.number().int().min(0) }).strict(),
  z.object({ ...base, type: z.literal('sortie'), code: text(4000), reponses: z.array(z.string().min(1).max(4000)).min(1) }).strict(),
  z.object({ ...base, type: z.literal('completer'), code: text(4000).refine((c) => c.includes('___'), 'trou ___ absent'), reponses: z.array(text(500)).min(1) }).strict(),
  z.object({
    ...base, type: z.literal('code'), code: text(4000), fonction: z.string().regex(/^[a-z_][a-z0-9_]*$/),
    tests: z.array(z.object({ entrees: z.array(z.unknown()), sortie: z.unknown() }).strict()).min(2),
  }).strict(),
]).superRefine((x, ctx) => {
  if (x.type !== 'qcm') return;
  if (x.bonne >= x.choix.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'bonne hors des choix', path: ['bonne'] });
  if (new Set(x.choix).size !== x.choix.length) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'choix en double', path: ['choix'] });
});

export interface ContentExercise {
  id: string;
  competences: string[];
  type: ExerciseType;
  difficulte: 1 | 2 | 3;
  enonce: string;
  indices: string[];
  explication: string;
  auteur: string;
  statut?: 'brouillon' | 'publie';
  code?: string;
  choix?: string[];
  bonne?: number;
  reponses?: string[];
  fonction?: string;
  tests?: Array<{ entrees: unknown[]; sortie: unknown }>;
}

/** Partie visible par l'étudiant. */
export interface ExerciseContent {
  code?: string;
  choices?: string[];
  /** VERIF.1 — identifiants stables des choix (même ordre que choices). */
  choice_ids?: string[];
}

/** Secret de correction : jamais envoyé à un étudiant avant sa réponse (et seulement via « Voir la solution »). */
export type ExerciseAnswer =
  | { correct_index: number; /** VERIF.1 — identifiant stable de la bonne réponse. */ correct_id?: string }
  | { accepted: string[] }
  | { function: string; tests: Array<{ inputs: unknown[]; output: unknown }> };

/** Conversion fichier de contenu → colonnes de la table exercises. */
export function fromContentFile(x: ContentExercise): { content: ExerciseContent; answer: ExerciseAnswer } {
  switch (x.type) {
    case 'qcm':
      return { content: { choices: x.choix! }, answer: { correct_index: x.bonne! } };
    case 'sortie':
    case 'completer':
      return { content: { code: x.code! }, answer: { accepted: x.reponses! } };
    case 'code':
      return {
        content: { code: x.code! },
        answer: { function: x.fonction!, tests: x.tests!.map((t) => ({ inputs: t.entrees, output: t.sortie })) },
      };
  }
}
