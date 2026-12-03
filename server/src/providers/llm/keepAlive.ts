// PERF.2 — durée de chargement des modèles dans Ollama (keep_alive). Le serveur n'impose AUCUNE durée par défaut :
// sans valeur dans server/.env, rien n'est envoyé et OLLAMA_KEEP_ALIVE (réglage d'Ollama) s'applique.
// Jamais envoyé à un service distant (OpenAI, Groq…), qui refuserait ce champ inconnu.

/** LLM servi sur cette machine (Ollama). */
export function isLocalLlm(baseUrl: string): boolean {
  try {
    const h = new URL(baseUrl).hostname;
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

/** Champ à ajouter au corps de la requête : { keep_alive } si une durée est fixée et le serveur local, sinon rien. */
export function keepAliveField(baseUrl: string | undefined, value: string | undefined): { keep_alive?: string | number } {
  if (!value || !baseUrl || !isLocalLlm(baseUrl)) return {};
  // Ollama attend un nombre pour -1 / des secondes nues, une chaîne pour « 10m ».
  return { keep_alive: /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value };
}
