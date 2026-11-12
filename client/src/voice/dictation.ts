// VOIX.1 (A) — dictée : fonctions pures (testées) pour l'enregistrement, les erreurs et le texte inséré.

/** Durée maximale d'un message vocal (secondes côté client). */
export const DICTATION_MAX_MS = 60_000;
/** Silence prolongé après la parole : arrêt automatique. */
export const DICTATION_SILENCE_MS = 1_500;
/** En dessous, l'enregistrement est trop court pour être transcrit. */
export const DICTATION_MIN_BYTES = 1_500;

/** Premier type d'enregistrement supporté (Opus dans webm, sinon ogg). Chaîne vide si aucun. */
export function pickRecorderMimeType(isSupported: (type: string) => boolean): string {
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg']) {
    if (isSupported(t)) return t;
  }
  return '';
}

/** Message en français pour une erreur d'accès au micro (nom d'erreur DOM). */
export function micErrorMessage(name: string): string {
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return "Le micro est bloqué. Autorisez-le dans la barre d'adresse du navigateur (icône du cadenas ou de la caméra), puis réessayez.";
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'Aucun micro détecté. Branchez un micro, puis réessayez.';
    case 'NotReadableError':
    case 'AbortError':
    case 'TrackStartError':
      return 'Le micro est utilisé par une autre application. Fermez-la, puis réessayez.';
    case 'unsupported':
      return "L'enregistrement n'est pas disponible sur ce navigateur.";
    default:
      return "Le micro n'est pas disponible. Réessayez.";
  }
}

/** Niveau sonore 0 à 1 (valeur efficace) à partir d'un échantillon temporel d'AnalyserNode (128 = silence). */
export function levelFromSamples(samples: Uint8Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = (samples[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 2.5);
}

/** Arrêt par durée maximale. */
export function shouldAutoStop(elapsedMs: number, maxMs: number = DICTATION_MAX_MS): boolean {
  return elapsedMs >= maxMs;
}

/** Texte à insérer dans le champ : ajouté après le texte existant, avec un espace. */
export function dictationText(current: string, dictated: string): string {
  const add = dictated.trim();
  if (!add) return current;
  const base = current.replace(/\s+$/, '');
  return base ? `${base} ${add}` : add;
}

/** Durée affichée : m:ss. */
export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Préférence « Envoyer directement après la dictée » (désactivée par défaut). */
export const AUTO_SEND_KEY = 'nexora.dictation.autoSend';

export function readAutoSend(storage: Pick<Storage, 'getItem'> | null | undefined): boolean {
  try {
    return storage?.getItem(AUTO_SEND_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeAutoSend(storage: Pick<Storage, 'setItem'> | null | undefined, value: boolean): void {
  try {
    storage?.setItem(AUTO_SEND_KEY, value ? '1' : '0');
  } catch {
    // Stockage indisponible (navigation privée, blocage) : la préférence vaut pour la page en cours.
  }
}

/** Réponse du serveur /api/stt en erreur : message clair, et s'il faut passer à la dictée du navigateur. */
export function serverDictationFailure(status: number, code?: string): { fallback: boolean; message: string } {
  if (status === 413) return { fallback: false, message: 'Message vocal trop long (60 secondes maximum). Réessayez plus court.' };
  if (status === 415) return { fallback: false, message: "Format audio non accepté. Réessayez avec le micro du navigateur." };
  if (status === 429) return { fallback: false, message: 'Trop de messages vocaux. Réessayez dans un instant.' };
  if (status === 401) return { fallback: false, message: 'Connectez-vous pour dicter votre message.' };
  if (status === 503 || status === 500 || status === 0) {
    const notConfigured = code === 'STT_NOT_CONFIGURED';
    return {
      fallback: true,
      message: notConfigured
        ? 'Dictée serveur non disponible : la dictée du navigateur est utilisée.'
        : 'Transcription indisponible : la dictée du navigateur est utilisée.',
    };
  }
  return { fallback: true, message: 'Transcription impossible : la dictée du navigateur est utilisée.' };
}

/** Message en français pour une erreur de la reconnaissance du navigateur (événement onerror). */
export function speechErrorMessage(code: string): string {
  switch (code) {
    case 'no-speech':
      return "Je n'ai rien entendu. Parlez plus fort ou plus près du micro, puis réessayez.";
    case 'audio-capture':
      return 'Aucun micro détecté, ou le micro ne répond pas.';
    case 'network':
      return 'La dictée du navigateur a besoin d\'une connexion internet. Vérifiez votre réseau.';
    case 'not-allowed':
      return micErrorMessage('NotAllowedError');
    case 'service-not-allowed':
      return 'Le service de reconnaissance vocale du navigateur est bloqué. Écrivez votre message.';
    case 'aborted':
      return 'Dictée interrompue.';
    case 'language-not-supported':
      return 'Le français n\'est pas pris en charge par la dictée de ce navigateur.';
    default:
      return `Erreur de la dictée du navigateur (${code || 'inconnue'}). Écrivez votre message.`;
  }
}

/** Erreur de transcription réessayable (réseau, délai, indisponibilité passagère). */
export function transcriptionRetryable(status: number): boolean {
  return status === 0 || status === 500 || status === 502 || status === 503 || status === 504;
}
