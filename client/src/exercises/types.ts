// CAT.2 — types partagés du moteur d'exercices (miroir des réponses du serveur, sans réponse attendue).
export type ExerciseType = 'qcm' | 'sortie' | 'completer' | 'code';

export interface PublicTest {
  entrees: unknown[];
  /** Empreinte SHA-256 de la valeur attendue (forme canonique salée par l'id). */
  attendu_sha256: string;
}

export interface PublicExercise {
  id: string;
  type: ExerciseType;
  difficulte: 1 | 2 | 3;
  enonce: string;
  code: string | null;
  choix: string[] | null;
  fonction: string | null;
  tests: PublicTest[] | null;
  indices: number;
  competences: Array<{ id: string; name: string }>;
}

export interface OfferedExercise {
  exercise: PublicExercise;
  motif: 'lacune' | 'non-evaluee' | 'autre';
  skill: { id: string; name: string };
  p: number | null;
}

export interface Verdict {
  juste: boolean;
  bonne: string | null;
  explication: string;
  competences: Array<{ id: string; name: string }>;
  lacunes: Array<{ kc: string; name: string; p: number }>;
  created: boolean;
}

/** Réponse de l'étudiant, selon le type de l'exercice. */
export type Reponse =
  | { choix: number }
  | { texte: string }
  | { reussies: number; total: number };

/** Contexte envoyé à la tutrice avec un tour (aucune réponse attendue). */
export type TutorExerciseContext =
  | {
      kind: 'offered';
      type: ExerciseType;
      enonce: string;
      code: string | null;
      choix: string[] | null;
      competences: string[];
    }
  | { kind: 'none' }
  | {
      kind: 'verdict';
      juste: boolean;
      competences: string[];
      explication: string;
      lacunes: string[];
    };
