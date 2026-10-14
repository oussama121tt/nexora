/**
 * Tâche C5, LOT 1A — diagnostic de liaison des clips VRMA au squelette.
 * Logique pure (aucune dépendance three.js) : un clip déclare des os
 * humanoïdes (humanBones du .vrma) ; une piste n'est jouée que si le modèle
 * expose l'os normalisé correspondant. Ex. tutrice_mpfb.vrm (52 os, sans
 * leftEye/rightEye car lookAt de type expression) lie 52/54 = 96,3 % des
 * pistes des 102 clips ; tuteur_v2.vrm (54 os) lie 100 %.
 */

export interface ClipBindingReport {
  /** Nombre total de pistes os du clip. */
  total: number;
  /** Pistes liées (os présent dans le modèle). */
  bound: number;
  /** Noms d'os du clip absents du modèle. */
  unbound: string[];
  /** bound/total en %, 100 si total vaut 0 (clip sans piste os). */
  pct: number;
}

export function bindingReport(
  clipBones: readonly string[],
  modelBones: ReadonlySet<string> | readonly string[]
): ClipBindingReport {
  const set = new Set<string>(modelBones as Iterable<string>);
  const unbound = [...new Set(clipBones)].filter((b) => !set.has(b)).sort();
  const total = new Set(clipBones).size;
  const bound = total - unbound.length;
  return {
    total,
    bound,
    unbound,
    pct: total === 0 ? 100 : Math.round((bound / total) * 1000) / 10,
  };
}
