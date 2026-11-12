// CAT.2 — ce qui part vers le navigateur AVANT soumission. Jamais : bonne réponse, réponses acceptées,
// valeurs attendues des épreuves (seule leur empreinte SHA-256 salée part), explication, solution.
import type { BankExercise, ExerciseType } from './bank.js';
import { empreinte, canonique } from './grade.js';

export interface PublicTest {
  entrees: unknown[];
  /** Empreinte SHA-256 de la valeur attendue (forme canonique, salée par l'id). */
  attendu_sha256: string;
}

export interface PublicExercise {
  id: string;
  type: ExerciseType;
  difficulte: 1 | 2 | 3;
  enonce: string;
  /** Code affiché (sortie, completer, code) ; null pour un qcm sans code. */
  code: string | null;
  /** Propositions d'un qcm (ordre fixe, sans la bonne réponse). */
  choix: string[] | null;
  /** Nom de la fonction à écrire (code). */
  fonction: string | null;
  /** Épreuves (code) : entrées et empreintes des sorties attendues. */
  tests: PublicTest[] | null;
  /** Nombre d'indices disponibles (le texte d'un indice part avec « Indice »). */
  indices: number;
  /** Compétences : identifiant et nom (renseigné par la route). */
  competences: Array<{ id: string; name: string }>;
}

export function publicExercise(ex: BankExercise, noms: (id: string) => string): PublicExercise {
  return {
    id: ex.id,
    type: ex.type,
    difficulte: ex.difficulte,
    enonce: ex.enonce,
    code: ex.code,
    choix: ex.type === 'qcm' ? [...(ex.choix ?? [])] : null,
    fonction: ex.type === 'code' ? ex.fonction : null,
    tests:
      ex.type === 'code' && ex.tests
        ? ex.tests.map((t) => ({
            entrees: t.entrees,
            attendu_sha256: empreinte(ex.id, canonique(t.sortie)),
          }))
        : null,
    indices: ex.indices.length,
    competences: ex.competences.map((id) => ({ id, name: noms(id) })),
  };
}

/** Indice de rang donné (0 = premier), ou null s'il n'existe pas. Un indice ne donne pas la réponse. */
export function indiceDe(ex: BankExercise, rang: number): string | null {
  return Number.isInteger(rang) && rang >= 0 && rang < ex.indices.length ? ex.indices[rang] : null;
}
