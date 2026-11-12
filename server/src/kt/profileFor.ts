// AUTH.1 — profil de maîtrise d'une clé d'étudiant (même calcul que GET /api/kt/profile).
// KT.5 : noms français et parcours appliqués si le catalogue est disponible ; sinon profil brut.
import type { KtHistoryStore } from './historyStore.js';
import type { KtClient } from './ktClient.js';
import { KtUnavailableError } from './ktClient.js';
import { analyseOptions, applyCatalogue, type CatalogueSource } from './catalogue.js';
import { analyse, emptyProfile, type KtProfile } from './profile.js';

/**
 * Erreurs : KtUnavailableError (service KT) ou DbUnavailableError (base) remontent à l'appelant,
 * sauf sans historique : le profil vide (« À découvrir ») ne demande pas le moteur.
 */
export async function profileFor(
  key: string,
  store: KtHistoryStore,
  client: KtClient,
  catalogue?: CatalogueSource,
): Promise<KtProfile> {
  const history = await store.history(key);
  const index = (await catalogue?.index()) ?? null;
  if (history.length === 0) {
    try {
      const skills = applyCatalogue([...(await client.meta()).skills], index);
      return analyse([], { mastery: {} }, skills, analyseOptions(index));
    } catch (err) {
      if (err instanceof KtUnavailableError) return emptyProfile();
      throw err;
    }
  }
  const skills = applyCatalogue([...(await client.meta()).skills], index);
  const state = await client.state(history);
  const profile = analyse(history, state, skills, analyseOptions(index));
  store.commit(key, history, profile);
  return profile;
}
