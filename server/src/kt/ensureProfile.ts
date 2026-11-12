// Chat : si le profil KT n'est pas en mémoire (ex. après un redémarrage) mais que l'étudiant a un
// historique en base, on le calcule une fois avant de construire le prompt.
// Même délai que /api/kt (KT_TIMEOUT_MS, borné par KtClient) et même principe d'erreur : ici, le chat
// répond sans bloc KT plutôt que de renvoyer 503. Aucun détail d'erreur n'est journalisé.
import type { KtClient } from './ktClient.js';
import type { KtHistoryStore } from './historyStore.js';
import { analyseOptions, applyCatalogue, type CatalogueSource } from './catalogue.js';
import { analyse } from './profile.js';
import { isValidSessionId } from './store.js';

export async function ensureKtProfile(
  sid: unknown,
  store: KtHistoryStore,
  client: KtClient,
  catalogue?: CatalogueSource,
): Promise<void> {
  if (!isValidSessionId(sid) || store.profile(sid) !== null) return;
  try {
    const history = await store.history(sid);
    if (history.length === 0) return; // sans historique : prompt inchangé
    const index = (await catalogue?.index()) ?? null;
    const meta = await client.meta();
    const state = await client.state(history);
    store.commit(sid, history, analyse(history, state, applyCatalogue(meta.skills, index), analyseOptions(index)));
  } catch {
    // Volontairement silencieux : base ou service KT indisponible → le chat continue sans bloc KT.
  }
}
