// UI.3 — libellé lisible du moteur de voix (remplace « Moteur : — »). Rien s'il est inconnu.
export interface EngineInfo { engine?: unknown; lipSyncLevel?: unknown; chain?: unknown }

export function engineStatusText(info: EngineInfo, fallbackActive: boolean): string | null {
  if (fallbackActive) return 'Voix de secours (bips)';
  if (typeof info.engine !== 'string') return null;
  const level = typeof info.lipSyncLevel === 'string' ? ` (${info.lipSyncLevel})` : '';
  const chain = typeof info.chain === 'string' ? ` · ${info.chain}` : '';
  return info.engine.startsWith('browser')
    ? `Moteur actif : navigateur, visèmes estimés${level}${chain}`
    : `Moteur actif : serveur${level}${chain}`;
}
