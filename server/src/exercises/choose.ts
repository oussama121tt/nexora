// CAT.2 — choix de l'exercice suivant (B2). Fonction pure : la prédiction KT est injectée.
//
// Règle :
//  1. compétences retenues : celles du parcours qui ont au moins un exercice ;
//  2. groupe prioritaire : les lacunes d'abord, puis les compétences « non évaluées », puis les autres ;
//     à l'intérieur d'un groupe, l'ordre de l'arbre (ordre du parcours) décide ;
//  3. pour la compétence retenue, l'exercice dont la chance de réussite prédite est la plus proche de 0,7 ;
//     sans prédiction (moteur KT indisponible), le premier exercice de la liste ;
//  4. jamais deux fois le même exercice d'affilée : le précédent est écarté, sauf s'il est le seul.
import type { Bank, BankExercise } from './bank.js';
import { exercisesOf, skillsWithExercises } from './bank.js';

export const CIBLE_REUSSITE = 0.7;

export type MotifChoix = 'lacune' | 'non-evaluee' | 'autre';

export interface Choix {
  exercise: BankExercise;
  /** Compétence retenue pour ce choix (la première de l'exercice). */
  skill: string;
  motif: MotifChoix;
  /** Chance de réussite prédite par le modèle KT, null si inconnue. */
  p: number | null;
}

export interface EntreeChoix {
  bank: Bank;
  /** Compétences en lacune (ordre indifférent : l'ordre de l'arbre est appliqué). */
  lacunes: ReadonlySet<string>;
  /** Compétences du parcours sans aucune réponse. */
  nonEvaluees: ReadonlySet<string>;
  /** Identifiant de l'exercice précédent (jamais deux fois de suite). */
  precedent: string | null;
  /** Probabilité prédite de réussite d'un exercice (moyenne sur ses compétences) ; null si inconnue. */
  predire: (exercise: BankExercise) => Promise<number | null>;
}

export async function choisirExercice(entree: EntreeChoix): Promise<Choix | null> {
  const avec = skillsWithExercises(entree.bank);
  if (avec.length === 0) return null;

  const lacunes = avec.filter((c) => entree.lacunes.has(c));
  const nonEval = avec.filter((c) => entree.nonEvaluees.has(c));
  let groupe: string[];
  let motif: MotifChoix;
  if (lacunes.length > 0) {
    groupe = lacunes;
    motif = 'lacune';
  } else if (nonEval.length > 0) {
    groupe = nonEval;
    motif = 'non-evaluee';
  } else {
    groupe = avec;
    motif = 'autre';
  }
  const competence = groupe[0];

  const candidats = exercisesOf(entree.bank, competence);
  const hors = candidats.filter((e) => e.id !== entree.precedent);
  const liste = hors.length > 0 ? hors : candidats;

  const mesures = await Promise.all(liste.map(async (exercise) => ({ exercise, p: await entree.predire(exercise) })));
  let meilleur = mesures[0];
  for (const m of mesures) {
    if (m.p === null) continue;
    if (meilleur.p === null || Math.abs(m.p - CIBLE_REUSSITE) < Math.abs(meilleur.p - CIBLE_REUSSITE)) meilleur = m;
  }
  return { exercise: meilleur.exercise, skill: competence, motif, p: meilleur.p };
}
