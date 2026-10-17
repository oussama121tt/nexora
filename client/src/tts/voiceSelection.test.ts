import { describe, expect, it } from 'vitest';
import { isFemaleVoice, isNeuralVoice, pickFrenchVoice, pickLocalFallback, type VoiceLike } from './voiceSelection.js';

const v = (name: string, lang: string, localService = true): VoiceLike => ({ name, lang, localService });

const DENISE_ONLINE = v('Microsoft Denise Online (Natural) - French (France)', 'fr-FR', false);
const HENRI_ONLINE = v('Microsoft Henri Online (Natural) - French (France)', 'fr-FR', false);
const SYLVIE_ONLINE_CA = v('Microsoft Sylvie Online (Natural) - French (Canada)', 'fr-CA', false);
const HORTENSE_LOCAL = v('Microsoft Hortense - French (France)', 'fr-FR', true);
const SYLVIE_LOCAL_CA = v('Microsoft Sylvie - French (Canada)', 'fr-CA', true);
const CHARLINE_LOCAL_BE = v('Microsoft Charline - French (Belgium)', 'fr-BE', true);
const GOOGLE_FR = v('Google français', 'fr-FR', false);
const ENGLISH = v('Microsoft Zira - English (United States)', 'en-US', true);

describe('voiceSelection — classement des voix françaises (§2C.22)', () => {
  it('détecte le genre et la qualité neuronale par le nom', () => {
    expect(isNeuralVoice(DENISE_ONLINE)).toBe(true);
    expect(isFemaleVoice(DENISE_ONLINE)).toBe(true);
    expect(isNeuralVoice(HORTENSE_LOCAL)).toBe(false);
    expect(isFemaleVoice(HENRI_ONLINE)).toBe(false);
    expect(isFemaleVoice(GOOGLE_FR)).toBe(false);
  });

  it('préfère une voix française féminine neuronale (fr-FR d’abord)', () => {
    const picked = pickFrenchVoice([HENRI_ONLINE, SYLVIE_ONLINE_CA, DENISE_ONLINE, HORTENSE_LOCAL], false);
    expect(picked?.name).toContain('Denise');
  });

  it('à qualité égale, fr-FR passe avant fr-CA, fr-CA avant fr-BE', () => {
    expect(pickFrenchVoice([CHARLINE_LOCAL_BE, SYLVIE_LOCAL_CA, HORTENSE_LOCAL], false)?.name).toContain('Hortense');
    expect(pickFrenchVoice([CHARLINE_LOCAL_BE, SYLVIE_LOCAL_CA], false)?.name).toContain('Sylvie');
  });

  it('une voix neuronale masculine passe avant une féminine non neuronale (qualité d’abord)', () => {
    expect(pickFrenchVoice([HORTENSE_LOCAL, HENRI_ONLINE], false)?.name).toContain('Henri');
  });

  it('ignore les voix non françaises ; aucune voix française renvoie null', () => {
    expect(pickFrenchVoice([ENGLISH], false)).toBeNull();
    expect(pickFrenchVoice([], false)).toBeNull();
  });

  it('hors ligne : aucune voix en ligne ne peut être choisie', () => {
    expect(pickFrenchVoice([DENISE_ONLINE, HORTENSE_LOCAL], true)?.name).toContain('Hortense');
    expect(pickFrenchVoice([DENISE_ONLINE, GOOGLE_FR], true)).toBeNull();
  });

  it('repli local : une voix locale française, sinon une voix locale quelconque', () => {
    expect(pickLocalFallback([DENISE_ONLINE, HORTENSE_LOCAL])?.name).toContain('Hortense');
    expect(pickLocalFallback([DENISE_ONLINE, ENGLISH])?.name).toContain('Zira');
    expect(pickLocalFallback([DENISE_ONLINE])).toBeNull();
  });
});
