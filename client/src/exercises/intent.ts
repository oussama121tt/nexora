// CAT.2 (B6) — détection d'une demande d'exercice dans le texte de l'étudiant (au plus simple).
// Une demande contient le mot « exercice » ET une formule de demande. « J'ai fait un exercice, il est juste ? »
// n'en est pas une : aucune formule de demande.
const MOT_EXERCICE = /\bexercices?\b/i;
const FORMULE_DEMANDE =
  /\b(donne|donnes|donner|propose|proposes|proposer|veux|voudrais|veut|autre|encore|nouvel|nouveau|suivant|prochain|j'en\s+veux|fais[- ]moi|faire)\b/i;

export function isExerciseRequest(texte: string): boolean {
  return MOT_EXERCICE.test(texte) && FORMULE_DEMANDE.test(texte);
}
