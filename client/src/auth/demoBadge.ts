// UI.3 — badge « Mode démo » : seulement pour un visiteur non connecté, et seulement si le LLM est en mode démo.
export function demoBadgeVisible(llmMock: boolean, account: unknown): boolean {
  return llmMock && (account === null || account === undefined);
}
