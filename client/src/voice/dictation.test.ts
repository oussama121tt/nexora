// VOIX.1 (A) — logique de la dictée : type d'enregistrement, erreurs du micro, niveau, arrêt, texte, repli.
import { describe, it, expect } from 'vitest';
import {
  pickRecorderMimeType, micErrorMessage, levelFromSamples, shouldAutoStop, dictationText, formatElapsed,
  readAutoSend, writeAutoSend, serverDictationFailure, DICTATION_MAX_MS, AUTO_SEND_KEY, speechErrorMessage, transcriptionRetryable,
} from './dictation.js';

describe('type d\'enregistrement', () => {
  it('préfère webm/opus, puis webm, puis ogg', () => {
    expect(pickRecorderMimeType(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecorderMimeType((t) => t === 'audio/ogg')).toBe('audio/ogg');
    expect(pickRecorderMimeType(() => false)).toBe('');
  });
});

describe('erreurs du micro', () => {
  it('refus de permission : message en français expliquant comment l\'autoriser', () => {
    const m = micErrorMessage('NotAllowedError');
    expect(m).toMatch(/bloqué/);
    expect(m).toMatch(/barre d'adresse/);
  });

  it('pas de micro, micro occupé, inconnu', () => {
    expect(micErrorMessage('NotFoundError')).toMatch(/Aucun micro/);
    expect(micErrorMessage('NotReadableError')).toMatch(/autre application/);
    expect(micErrorMessage('Whatever')).toMatch(/pas disponible/);
  });
});

describe('niveau sonore', () => {
  it('silence (128) : 0 ; signal fort : proche de 1', () => {
    expect(levelFromSamples(new Uint8Array(64).fill(128))).toBe(0);
    expect(levelFromSamples(new Uint8Array(64).fill(255))).toBe(1);
    expect(levelFromSamples(new Uint8Array(0))).toBe(0);
  });

  it('un signal faible donne un niveau faible mais non nul', () => {
    const quiet = new Uint8Array(64).map((_, i) => 128 + (i % 2 ? 4 : -4));
    const level = levelFromSamples(quiet);
    expect(level).toBeGreaterThan(0);
    expect(level).toBeLessThan(0.2);
  });
});

describe('arrêt automatique et durée', () => {
  it('arrêt à 60 s (et pas avant)', () => {
    expect(shouldAutoStop(DICTATION_MAX_MS - 1)).toBe(false);
    expect(shouldAutoStop(DICTATION_MAX_MS)).toBe(true);
  });

  it('durée affichée m:ss', () => {
    expect(formatElapsed(0)).toBe('0:00');
    expect(formatElapsed(7_900)).toBe('0:07');
    expect(formatElapsed(61_000)).toBe('1:01');
  });
});

describe('texte inséré dans le champ', () => {
  it('champ vide : le texte dicté seul, sans espaces superflus', () => {
    expect(dictationText('', '  Bonjour  ')).toBe('Bonjour');
  });

  it('texte existant : ajouté après un espace, sans doublon d\'espace', () => {
    expect(dictationText('Salut   ', 'comment ça va')).toBe('Salut comment ça va');
  });

  it('dictée vide : champ inchangé', () => {
    expect(dictationText('Gardé', '   ')).toBe('Gardé');
  });
});

describe('préférence « envoyer après la dictée »', () => {
  function memory(): Storage {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => { data.set(k, v); },
    } as unknown as Storage;
  }

  it('désactivée par défaut, persistante quand activée', () => {
    const store = memory();
    expect(readAutoSend(store)).toBe(false);
    writeAutoSend(store, true);
    expect(readAutoSend(store)).toBe(true);
    expect(store.getItem(AUTO_SEND_KEY)).toBe('1');
  });

  it('stockage indisponible : pas d\'erreur', () => {
    const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    expect(readAutoSend(broken)).toBe(false);
    expect(() => writeAutoSend(broken, true)).not.toThrow();
    expect(readAutoSend(null)).toBe(false);
  });
});

describe('erreurs du serveur de dictée', () => {
  it('413, 415, 429, 401 : pas de repli, message clair', () => {
    expect(serverDictationFailure(413).fallback).toBe(false);
    expect(serverDictationFailure(413).message).toMatch(/60 secondes/);
    expect(serverDictationFailure(415).fallback).toBe(false);
    expect(serverDictationFailure(429).message).toMatch(/Trop de messages/);
    expect(serverDictationFailure(401).message).toMatch(/Connectez-vous/);
  });

  it('503 non configuré, 503 indisponible, réseau : repli sur la dictée du navigateur', () => {
    const notConfigured = serverDictationFailure(503, 'STT_NOT_CONFIGURED');
    expect(notConfigured.fallback).toBe(true);
    expect(notConfigured.message).toMatch(/navigateur/);
    expect(serverDictationFailure(503, 'STT_UNAVAILABLE').fallback).toBe(true);
    expect(serverDictationFailure(0).fallback).toBe(true);
  });
});

describe('FIX.2 — erreurs de la dictée du navigateur', () => {
  it('chaque erreur connue a un message en français, distinct', () => {
    const codes = ['no-speech', 'audio-capture', 'network', 'not-allowed', 'service-not-allowed', 'aborted', 'language-not-supported'];
    const messages = codes.map(speechErrorMessage);
    for (const m of messages) expect(m.length).toBeGreaterThan(10);
    expect(new Set(messages).size).toBe(codes.length);
    expect(speechErrorMessage('no-speech')).toMatch(/rien entendu/);
    expect(speechErrorMessage('not-allowed')).toMatch(/bloqué/);
  });

  it('code inconnu : message générique avec le code', () => {
    expect(speechErrorMessage('bizarre')).toMatch(/bizarre/);
  });
});

describe('FIX.2 — nouvel essai de transcription', () => {
  it('erreurs réseau et 5xx réessayables ; 4xx non', () => {
    expect(transcriptionRetryable(0)).toBe(true);
    expect(transcriptionRetryable(503)).toBe(true);
    expect(transcriptionRetryable(429)).toBe(false);
    expect(transcriptionRetryable(413)).toBe(false);
    expect(transcriptionRetryable(401)).toBe(false);
  });
});
