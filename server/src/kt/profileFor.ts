// AUTH.1 — profil de maîtrise d'une clé d'étudiant (même calcul que GET /api/kt/profile).
import type { KtHistoryStore } from './historyStore.js';
import type { KtClient } from './ktClient.js';
import { analyse, emptyProfile, type KtProfile } from './profile.js';

/** Erreurs : KtUnavailableError (service KT) ou DbUnavailableError (base) remontent à l'appelant. */
export async function profileFor(key: string, store: KtHistoryStore, client: KtClient): Promise<KtProfile> {
  const history = await store.history(key);
  if (history.length === 0) return emptyProfile();
  const skills = [...(await client.meta()).skills];
  const state = await client.state(history);
  const profile = analyse(history, state, skills);
  store.commit(key, history, profile);
  return profile;
}
