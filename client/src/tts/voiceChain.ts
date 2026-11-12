/**
 * NEXORA-FIX2 §2C.24 — chaîne de priorité des voix (mode « Auto »).
 *
 * Ordre (le premier niveau disponible et non en pause gagne) :
 *  1. serveur ElevenLabs (TTS_PROVIDER=elevenlabs, clé et voix renseignées) ;
 *  2. serveur OpenAI (TTS_PROVIDER=openai, clé présente) ;
 *  3. voix Edge « Natural/Online » française féminine (navigateur) ;
 *  4. Piper (point d'accroche : jamais prêt tant qu'il n'est pas implémenté) ;
 *  5. meilleure voix française locale (Hortense, Julie…), puis comportement d'avant.
 *
 * TTS.2 — un échec (réseau, quota, 4xx/5xx, plus de SERVER_FIRST_AUDIO_TIMEOUT_MS sans audio) ne fait
 * passer à la voix suivante que pour la phrase en cours. Trois échecs d'affilée mettent le niveau serveur
 * en pause pendant 5 minutes, puis il est réessayé. Le choix manuel dans le menu « Voix » passe avant tout :
 * seul le navigateur, avec cette voix.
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
/** Échecs d'affilée d'un niveau serveur avant une pause (TTS.2). */
export const SERVER_FAILURES_BEFORE_PAUSE = 3;
/** Durée de la pause d'un niveau serveur après ces échecs : 5 minutes, puis nouvel essai (TTS.2). */
export const SERVER_PAUSE_MS = 5 * 60 * 1000;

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

export interface FailOutcome {
  /** Niveau suivant pour la phrase en cours (null si la chaîne est épuisée). */
  next: ChainLevel | null;
  /** Vrai si ce niveau vient d'être mis en pause (3 échecs d'affilée). */
  paused: boolean;
}

/**
 * État de la chaîne pendant une session (TTS.2).
 * - Un échec ne concerne que la phrase en cours : `current(tried)` et `fail(level, tried)` écartent les
 *   niveaux déjà essayés pour cette phrase. La phrase suivante repart du premier niveau.
 * - Un niveau serveur est mis en pause après SERVER_FAILURES_BEFORE_PAUSE échecs d'affilée, pendant
 *   SERVER_PAUSE_MS ; il est ensuite réessayé. Un succès remet son compteur à zéro.
 * - Notifications : une fois au premier échec de la session ; une fois au retour d'un niveau mis en pause.
 */
export class VoiceChain {
  private levels: ChainLevel[];
  private readonly consecutive = new Map<ChainLevel, number>();
  private readonly pausedUntil = new Map<ChainLevel, number>();
  private readonly wasPaused = new Set<ChainLevel>();
  private notified = false;

  constructor(levels: ChainLevel[], private readonly now: () => number = () => Date.now()) {
    this.levels = [...levels];
  }

  /** Remplace la liste (voix ou statut changés) en gardant les compteurs et les pauses. */
  refresh(levels: ChainLevel[]): void {
    this.levels = [...levels];
  }

  levelsList(): ChainLevel[] {
    return [...this.levels];
  }

  /** Vrai si le niveau est en pause à l'instant courant. Une pause écoulée est levée. */
  isPaused(level: ChainLevel): boolean {
    const until = this.pausedUntil.get(level);
    if (until === undefined) return false;
    if (this.now() >= until) {
      this.pausedUntil.delete(level);
      return false;
    }
    return true;
  }

  /** Premier niveau disponible : ni en pause, ni déjà essayé pour cette phrase. null si épuisé. */
  current(tried: ReadonlySet<ChainLevel> = new Set()): ChainLevel | null {
    return this.levels.find((level) => !tried.has(level) && !this.isPaused(level)) ?? null;
  }

  /**
   * Échec d'un niveau pour la phrase en cours. `tried` : niveaux déjà essayés pour cette phrase.
   * Renvoie le niveau suivant pour cette phrase, et si le niveau vient d'être mis en pause.
   */
  fail(level: ChainLevel, tried: ReadonlySet<ChainLevel> = new Set()): FailOutcome {
    const count = (this.consecutive.get(level) ?? 0) + 1;
    let paused = false;
    if (count >= SERVER_FAILURES_BEFORE_PAUSE && !isBrowserLevel(level) && level !== 'server') {
      this.pausedUntil.set(level, this.now() + SERVER_PAUSE_MS);
      this.wasPaused.add(level);
      this.consecutive.set(level, 0);
      paused = true;
    } else {
      this.consecutive.set(level, count);
    }
    const excluded = new Set(tried);
    excluded.add(level);
    return { next: this.current(excluded), paused };
  }

  /** Succès d'un niveau : compteur remis à zéro. Vrai si le niveau revient d'une pause (notification). */
  succeed(level: ChainLevel): boolean {
    this.consecutive.delete(level);
    if (this.wasPaused.has(level)) {
      this.wasPaused.delete(level);
      return true;
    }
    return false;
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
