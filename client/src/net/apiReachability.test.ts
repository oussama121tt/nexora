// FIX.3 — démarrage indépendant de l'API : premier essai à 3 s, relance toutes les 5 s, message une seule fois.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { surveillerApi } from './apiReachability.js';

afterEach(() => vi.useRealTimers());

/** Laisse passer les promesses en attente (résolution de la sonde) puis avance le temps. */
async function avancer(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

describe('surveillerApi', () => {
  it('ne touche pas à l’appelant : aucun essai avant le premier délai', async () => {
    vi.useFakeTimers();
    const sonde = vi.fn(async () => {});
    surveillerApi({ sonde, afficher: vi.fn(), masquer: vi.fn() });
    expect(sonde).not.toHaveBeenCalled();
    await avancer(2999);
    expect(sonde).not.toHaveBeenCalled();
    await avancer(1);
    expect(sonde).toHaveBeenCalledTimes(1);
  });

  it('API injoignable : message discret, puis nouvel essai toutes les 5 s, message affiché une seule fois', async () => {
    vi.useFakeTimers();
    const afficher = vi.fn();
    const masquer = vi.fn();
    const sonde = vi.fn(async () => { throw new Error('réseau'); });
    surveillerApi({ sonde, afficher, masquer });
    await avancer(3000);
    expect(afficher).toHaveBeenCalledTimes(1);
    await avancer(5000);
    await avancer(5000);
    expect(sonde).toHaveBeenCalledTimes(3);
    expect(afficher).toHaveBeenCalledTimes(1);
    expect(masquer).not.toHaveBeenCalled();
  });

  it('retour de l’API : le message est retiré, sans rechargement, et la sonde ne revient plus', async () => {
    vi.useFakeTimers();
    const afficher = vi.fn();
    const masquer = vi.fn();
    let disponible = false;
    const sonde = vi.fn(async () => {
      if (!disponible) throw new Error('réseau');
    });
    surveillerApi({ sonde, afficher, masquer });
    await avancer(3000);
    expect(afficher).toHaveBeenCalledTimes(1);
    disponible = true;
    await avancer(5000);
    expect(masquer).toHaveBeenCalledTimes(1);
    const appels = sonde.mock.calls.length;
    await avancer(60000);
    expect(sonde.mock.calls.length).toBe(appels);
  });
});
