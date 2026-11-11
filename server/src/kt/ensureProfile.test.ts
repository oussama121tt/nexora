// Chat : profil KT recalculé une fois après redémarrage (historique en base), sinon prompt inchangé.
import { describe, it, expect, vi } from 'vitest';
import { ensureKtProfile } from './ensureProfile.js';
import { KtClient } from './ktClient.js';
import { withKtProfile } from './store.js';
import type { KtHistoryStore } from './historyStore.js';
import type { HistoryItem, KtProfile } from './profile.js';
import { DbUnavailableError } from '../db/pool.js';

const SID = 'test-db1-chat';
const BASE = 'Tu es un tuteur.';
const history: HistoryItem[] = [
  { question: '', kcs: ['1'], correct: 0 },
  { question: '', kcs: ['1'], correct: 0 },
  { question: '', kcs: ['1'], correct: 1 },
];

/** Faux stockage : historique fixe, profil en mémoire, erreur de base optionnelle. */
function fakeStore(items: HistoryItem[], opts: { failing?: boolean; profile?: KtProfile } = {}) {
  let profile: KtProfile | null = opts.profile ?? null;
  const commit = vi.fn((_sid: string, _h: HistoryItem[], p: KtProfile) => {
    profile = p;
  });
  const store = {
    kind: 'postgres',
    history: async () => {
      if (opts.failing) throw new DbUnavailableError();
      return items;
    },
    profile: () => profile,
    commit,
  } as unknown as KtHistoryStore;
  return { store, commit };
}

/** Faux service KT : métadonnées, et état avec une compétence à 0,4 (lacune). */
function fakeClient(opts: { stateStatus?: number } = {}) {
  const fetchImpl = vi.fn(async (url: string) => {
    if (url.endsWith('/api/meta')) {
      return new Response(JSON.stringify({ card: {}, skills: [{ id: '1', name: 'Algèbre', answers: 0, questions: 0, success: 0 }], examples: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ trace: [], mastery: { '1': 0.4 }, candidate: 0.5 }), { status: opts.stateStatus ?? 200 });
  });
  return { client: new KtClient('http://kt.invalid', 2000, fetchImpl), fetchImpl };
}

describe('chat : profil KT après redémarrage', () => {
  it('profil déjà en mémoire : aucun appel au service, prompt inchangé ici', async () => {
    const existing = { worked: [], gaps: [], strengths: [] } as unknown as KtProfile;
    const { store, commit } = fakeStore(history, { profile: existing });
    const { client, fetchImpl } = fakeClient();
    await ensureKtProfile(SID, store, client);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('historique en base, profil absent : calcul unique, puis le prompt contient le bloc KT', async () => {
    const { store, commit } = fakeStore(history);
    const { client, fetchImpl } = fakeClient();
    await ensureKtProfile(SID, store, client);
    expect(fetchImpl).toHaveBeenCalledTimes(2); // métadonnées + état
    expect(commit).toHaveBeenCalledTimes(1);
    const prompt = withKtProfile(BASE, SID, store);
    expect(prompt.startsWith(BASE)).toBe(true);
    expect(prompt.length).toBeGreaterThan(BASE.length);

    // Un second message ne recalcule pas : le profil est en mémoire.
    await ensureKtProfile(SID, store, client);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('sans historique : aucun appel, prompt strictement inchangé', async () => {
    const { store, commit } = fakeStore([]);
    const { client, fetchImpl } = fakeClient();
    await ensureKtProfile(SID, store, client);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(withKtProfile(BASE, SID, store)).toBe(BASE);
  });

  it('service KT en erreur : pas d’exception, le chat continue sans bloc KT', async () => {
    const { store, commit } = fakeStore(history);
    const { client } = fakeClient({ stateStatus: 503 });
    await expect(ensureKtProfile(SID, store, client)).resolves.toBeUndefined();
    expect(commit).not.toHaveBeenCalled();
    expect(withKtProfile(BASE, SID, store)).toBe(BASE);
  });

  it('base en erreur : pas d’exception, le chat continue sans bloc KT', async () => {
    const { store, commit } = fakeStore(history, { failing: true });
    const { client, fetchImpl } = fakeClient();
    await expect(ensureKtProfile(SID, store, client)).resolves.toBeUndefined();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(withKtProfile(BASE, SID, store)).toBe(BASE);
  });

  it('en-tête de session invalide : rien à faire', async () => {
    const { store } = fakeStore(history);
    const { client, fetchImpl } = fakeClient();
    await ensureKtProfile('x', store, client);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
