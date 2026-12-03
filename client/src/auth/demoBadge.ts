// UI.3, corrigé en DASH.1 — badge du mode démo de la tutrice : affiché dès que le LLM est simulé (provider « mock »),
// pour TOUS les utilisateurs, connectés ou non. Les réponses simulées ne doivent jamais passer pour celles d'un modèle.
export const DEMO_BADGE_TEXT = 'Mode démo : réponses simulées';
export const DEMO_BADGE_TITLE = 'Aucun modèle de langage n’est branché : la tutrice renvoie des réponses préparées à l’avance.';

export function demoBadgeVisible(llmMock: boolean): boolean {
  return llmMock;
}
