// CAT.2 — correction serveur (qcm, sortie, completer) et empreintes des résultats attendus (code).
// Pur : aucune E/S. Les tests de code sont exécutés dans le navigateur (Pyodide) ; le serveur reçoit le résultat.
import { createHash } from 'node:crypto';
import type { BankExercise } from './bank.js';

/** Espaces normalisés : fins de ligne, espaces en bord et répétés réduits à un seul. Casse respectée (Python). */
export function normaliserReponse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** Sortie : fins de ligne et espaces de fin de ligne ignorés ; lignes vides de fin retirées ; casse respectée. */
export function normaliserSortie(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n+$/, '')
    .trim();
}

export function gradeQcm(ex: BankExercise, choix: number): boolean {
  return ex.bonne !== null && Number.isInteger(choix) && choix === ex.bonne;
}

export function gradeSortie(ex: BankExercise, texte: string): boolean {
  const donne = normaliserSortie(texte);
  return (ex.reponses ?? []).some((r) => normaliserSortie(r) === donne);
}

export function gradeCompletion(ex: BankExercise, texte: string): boolean {
  const donne = normaliserReponse(texte);
  return donne.length > 0 && (ex.reponses ?? []).some((r) => normaliserReponse(r) === donne);
}

/** Code : toutes les épreuves réussies dans le navigateur (le serveur vérifie seulement la cohérence du compte). */
export function gradeCode(ex: BankExercise, reussies: number, total: number): boolean {
  const attendu = ex.tests?.length ?? 0;
  return attendu > 0 && total === attendu && reussies === attendu;
}

/**
 * Forme canonique d'une valeur JSON : clés triées, sans espaces. Le navigateur produit la même forme
 * (json.dumps(sort_keys=True, separators=(',', ':'), ensure_ascii=False)) pour comparer un résultat.
 */
export function canonique(valeur: unknown): string {
  if (Array.isArray(valeur)) return `[${valeur.map(canonique).join(',')}]`;
  if (valeur !== null && typeof valeur === 'object') {
    const obj = valeur as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${canonique(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(valeur) ?? 'null';
}

/**
 * Empreinte SHA-256 du résultat attendu d'une épreuve, salée par l'identifiant de l'exercice.
 * Seule cette empreinte est envoyée au navigateur, jamais la valeur attendue.
 */
export function empreinte(exerciseId: string, canonique_: string): string {
  return createHash('sha256').update(`${exerciseId}\n${canonique_}`, 'utf8').digest('hex');
}
