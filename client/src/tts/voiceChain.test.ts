import { describe, expect, it } from 'vitest';
import { buildChain, VoiceChain, isBrowserLevel, SERVER_FIRST_AUDIO_TIMEOUT_MS, BROWSER_FIRST_AUDIO_TIMEOUT_MS, type ServerVoiceStatus } from './voiceChain.js';
import { pickNaturalFrenchFemale } from './voiceSelection.js';

describe('délais du premier audio (§2C.25)', () => {
  it('6 s pour les voix serveur, 4 s pour les voix navigateur', () => {
    expect(SERVER_FIRST_AUDIO_TIMEOUT_MS).toBe(6000);
    expect(BROWSER_FIRST_AUDIO_TIMEOUT_MS).toBe(4000);
  });
});

const ready = (provider: string): ServerVoiceStatus => ({ provider, ready: true, voice: 'v' });
const base = { mode: 'auto' as const, manualVoice: false, status: null, hasNaturalVoice: false, piperReady: false, browserAvailable: true };

describe('chaîne de voix — ordre de priorité (§2C.24)', () => {
  it('ElevenLabs prêt passe en premier, puis OpenAI, puis la voix Natural, puis locale', () => {
    expect(buildChain({ ...base, status: ready('elevenlabs'), hasNaturalVoice: true })).toEqual(['elevenlabs', 'edge-natural', 'browser-local']);
    expect(buildChain({ ...base, status: ready('openai'), hasNaturalVoice: true })).toEqual(['openai', 'edge-natural', 'browser-local']);
  });

  it('un fournisseur non prêt (clé ou voix absente) est ignoré', () => {
    expect(buildChain({ ...base, status: { provider: 'elevenlabs', ready: false, voice: null } })).toEqual(['browser-local']);
    expect(buildChain({ ...base, status: { provider: 'mock', ready: false, voice: null } })).toEqual(['browser-local']);
  });

  it('Piper ne passe qu’une fois prêt (point d’accroche : jamais prêt aujourd’hui)', () => {
    expect(buildChain({ ...base, hasNaturalVoice: true, piperReady: true })).toEqual(['edge-natural', 'piper', 'browser-local']);
  });

  it('un choix manuel de voix navigateur est prioritaire sur le serveur', () => {
    expect(buildChain({ ...base, manualVoice: true, status: ready('elevenlabs') })).toEqual(['browser-manual']);
  });

  it('mode serveur : pas de navigateur ; mode navigateur : pas de serveur', () => {
    expect(buildChain({ ...base, mode: 'server', status: ready('openai') })).toEqual(['server']);
    expect(buildChain({ ...base, mode: 'browser', status: ready('openai'), hasNaturalVoice: true })).toEqual(['edge-natural', 'browser-local']);
  });

  it('sans moteur navigateur, aucun niveau navigateur n’est proposé', () => {
    expect(buildChain({ ...base, browserAvailable: false, status: ready('openai') })).toEqual(['openai']);
  });

  it('isBrowserLevel distingue serveur et navigateur', () => {
    expect(isBrowserLevel('openai')).toBe(false);
    expect(isBrowserLevel('server')).toBe(false);
    expect(isBrowserLevel('edge-natural')).toBe(true);
    expect(isBrowserLevel('browser-manual')).toBe(true);
  });
});

describe('VoiceChain — repli et notification (§2C.24)', () => {
  it('un échec fait passer au niveau suivant, pour les phrases suivantes aussi', () => {
    const chain = new VoiceChain(['elevenlabs', 'openai', 'browser-local']);
    expect(chain.current()).toBe('elevenlabs');
    expect(chain.fail('elevenlabs')).toBe('openai');
    expect(chain.current()).toBe('openai');
    expect(chain.fail('openai')).toBe('browser-local');
  });

  it('la chaîne épuisée renvoie null', () => {
    const chain = new VoiceChain(['openai']);
    expect(chain.fail('openai')).toBeNull();
    expect(chain.current()).toBeNull();
  });

  it('refresh garde les échecs déjà constatés', () => {
    const chain = new VoiceChain(['openai', 'browser-local']);
    chain.fail('openai');
    chain.refresh(['openai', 'edge-natural', 'browser-local']);
    expect(chain.current()).toBe('edge-natural');
  });

  it('le message de repli n’est proposé qu’une fois par session', () => {
    const chain = new VoiceChain(['openai', 'browser-local']);
    expect(chain.takeFirstNotice()).toBe(true);
    expect(chain.takeFirstNotice()).toBe(false);
  });
});

describe('pickNaturalFrenchFemale — voix Natural française féminine (§2C.24)', () => {
  const v = (name: string, lang: string, localService = true) => ({ name, lang, localService });
  it('choisit une neuronale féminine française, pas une masculine ni une locale non neuronale', () => {
    const picked = pickNaturalFrenchFemale([
      v('Microsoft Henri Online (Natural) - French (France)', 'fr-FR', false),
      v('Microsoft Hortense - French (France)', 'fr-FR'),
      v('Microsoft Denise Online (Natural) - French (France)', 'fr-FR', false),
    ], false);
    expect(picked?.name).toContain('Denise');
  });
  it('hors ligne, une voix Natural en ligne n’est pas retenue', () => {
    expect(pickNaturalFrenchFemale([v('Microsoft Denise Online (Natural) - French (France)', 'fr-FR', false)], true)).toBeNull();
  });
});
