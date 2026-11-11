import { describe, it, expect, vi } from 'vitest';
import { once } from './KtPanel.js';
import { KtUnavailableError } from './ktApi.js';

describe('panneau KT : un seul nouvel essai sur délai dépassé', () => {
  it('timeout puis succès -> un nouvel essai, pas de message d\'erreur', async () => {
    const fn = vi.fn<() => Promise<void>>()
      .mockRejectedValueOnce(new KtUnavailableError('timeout'))
      .mockResolvedValueOnce(undefined);
    const onRetry = vi.fn();
    await expect(once(fn, onRetry)).resolves.toBeUndefined();
    expect(fn).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('timeout deux fois -> exactement deux appels, puis l\'erreur remonte (message « lent »)', async () => {
    const fn = vi.fn<() => Promise<void>>().mockRejectedValue(new KtUnavailableError('timeout'));
    const onRetry = vi.fn();
    const err = await once(fn, onRetry).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KtUnavailableError);
    expect((err as KtUnavailableError).reason).toBe('timeout');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('service arrêté (unreachable) -> aucun nouvel essai', async () => {
    const fn = vi.fn<() => Promise<void>>().mockRejectedValue(new KtUnavailableError('unreachable'));
    const onRetry = vi.fn();
    await expect(once(fn, onRetry)).rejects.toBeInstanceOf(KtUnavailableError);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
  });
});
