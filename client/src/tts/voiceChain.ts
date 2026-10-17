/**
 * NEXORA-FIX2 §2C.24 — chaîne de priorité des voix (mode « Auto »).
 *
 * Ordre (le premier niveau disponible et non en échec gagne) :
 *  1. serveur ElevenLabs (TTS_PROVIDER=elevenlabs, clé et voix renseignées) ;
 *  2. serveur OpenAI (TTS_PROVIDER=openai, clé présente) ;
 *  3. voix Edge « Natural/Online » française féminine (navigateur) ;
 *  4. Piper (point d'accroche : jamais prêt tant qu'il n'est pas implémenté) ;
 *  5. meilleure voix française locale (Hortense, Julie…), puis comportement d'avant.
 *
 * Un échec (réseau, quota, 4xx/5xx, plus de SERVER_FIRST_AUDIO_TIMEOUT_MS sans audio) fait
 * passer au niveau suivant pour la phrase en cours et les suivantes (session). Le choix
 * manuel dans le menu « Voix » passe avant tout : seul le navigateur, avec cette voix.
 */

export type TTSMode = 'auto' | 'server' | 'browser';

export type ChainLevel =
  | 'elevenlabs'
  | 'openai'
  | 'server'
  | 'edge-natural'
  | 'piper'
  | 'browser-local'
  | 'browser-manual';

/** Sous-ensemble du statut serveur utile à la chaîne (aucun secret). */
export interface ServerVoiceStatus {
  provider: string;
  ready: boolean;
  voice: string | null;
}

/**
 * Délai jusqu'au PREMIER audio d'un fournisseur serveur (6 s). Le serveur ne répond qu'une fois
 * l'audio de la phrase généré : le délai porte donc sur la première phrase (segmentée par l'app).
 */
export const SERVER_FIRST_AUDIO_TIMEOUT_MS = 6000;
/** Délai jusqu'au premier son d'une voix navigateur en ligne (4 s). */
export const BROWSER_FIRST_AUDIO_TIMEOUT_MS = 4000;

const BROWSER_LEVELS: ReadonlySet<ChainLevel> = new Set(['edge-natural', 'piper', 'browser-local', 'browser-manual']);

export function isBrowserLevel(level: ChainLevel): boolean {
  return BROWSER_LEVELS.has(level);
}

export interface ChainInput {
  mode: TTSMode;
  /** Un choix manuel de voix navigateur existe (menu « Voix »). */
  manualVoice: boolean;
  /** Statut serveur, null si injoignable. */
  status: ServerVoiceStatus | null;
  /** Une voix Edge Natural/Online française féminine est listée. */
  hasNaturalVoice: boolean;
  /** Piper est configuré et prêt (toujours false tant que non implémenté). */
  piperReady: boolean;
  /** Un moteur navigateur est disponible (speechSynthesis). */
  browserAvailable: boolean;
}

/** Niveaux, dans l'ordre de priorité, selon le mode et l'état. */
export function buildChain(input: ChainInput): ChainLevel[] {
  if (input.mode === 'server') return ['server'];
  if (input.manualVoice && input.browserAvailable) return ['browser-manual'];
  if (input.mode === 'browser') {
    const levels: ChainLevel[] = [];
    if (input.hasNaturalVoice && input.browserAvailable) levels.push('edge-natural');
    if (input.browserAvailable) levels.push('browser-local');
    return levels;
  }
  const levels: ChainLevel[] = [];
  if (input.status?.provider === 'elevenlabs' && input.status.ready) levels.push('elevenlabs');
  if (input.status?.provider === 'openai' && input.status.ready) levels.push('openai');
  if (input.hasNaturalVoice && input.browserAvailable) levels.push('edge-natural');
  if (input.piperReady) levels.push('piper');
  if (input.browserAvailable) levels.push('browser-local');
  return levels;
}

/** État de la chaîne pendant une session : niveaux en échec et notification unique. */
export class VoiceChain {
  private levels: ChainLevel[];
  private readonly failed = new Set<ChainLevel>();
  private notified = false;

  constructor(levels: ChainLevel[]) {
    this.levels = [...levels];
  }

  /** Remplace la liste (voix ou statut changés) en gardant les échecs déjà constatés. */
  refresh(levels: ChainLevel[]): void {
    this.levels = [...levels];
  }

  levelsList(): ChainLevel[] {
    return [...this.levels];
  }

  /** Premier niveau disponible et non en échec, ou null si la chaîne est épuisée. */
  current(): ChainLevel | null {
    return this.levels.find((level) => !this.failed.has(level)) ?? null;
  }

  /** Marque un niveau en échec et renvoie le suivant (null si épuisé). */
  fail(level: ChainLevel): ChainLevel | null {
    this.failed.add(level);
    return this.current();
  }

  /** Vrai une seule fois (premier échec de la session) : pour le message discret du chat. */
  takeFirstNotice(): boolean {
    if (this.notified) return false;
    this.notified = true;
    return true;
  }
}

export const CHAIN_LABELS: Record<ChainLevel, string> = {
  elevenlabs: 'ElevenLabs (serveur)',
  openai: 'OpenAI (serveur)',
  server: 'serveur',
  'edge-natural': 'voix Edge naturelle',
  piper: 'Piper (local)',
  'browser-local': 'voix locale du navigateur',
  'browser-manual': 'voix choisie dans le menu',
};
