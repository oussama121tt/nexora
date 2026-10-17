import { describe, it, expect } from 'vitest';
import {
  BEAT_POOL,
  BASE_POOL,
  IDLE_LONG_POOL,
  beatForSegment,
  clipDuration,
  isAutoAllowed,
  nextBeat,
  pickAvoid,
  splitPhrases,
  type DirectorRng,
} from './GestureDirector.js';
import { PROMOTED_TIER_B } from './gesturePolicy.js';

// RNG déterministes (spec C5 LOT 1B : RNG injectable).
const zero = (): number => 0;
function seqRng(vals: number[]): DirectorRng {
  let i = 0;
  return () => vals[i++ % vals.length];
}

describe('splitPhrases (C5 LOT 1B)', () => {
  it('découpe sur ponctuation FR/EN', () => {
    expect(splitPhrases('Bonjour ! Comment vas-tu ? Bien.')).toEqual([
      'Bonjour',
      'Comment vas-tu',
      'Bien',
    ]);
  });

  it('texte vide → aucun plan', () => {
    expect(splitPhrases('   ')).toEqual([]);
  });
});

describe('priorité des tags explicites (C5 LOT 1B)', () => {
  it('tag explicite → pas de beat auto (joué par la couche tags)', () => {
    expect(beatForSegment('Bonjour !', { explicitGesture: 'wave', rng: zero })).toBeNull();
  });
});

describe('mots-clés FR+EN (C5 LOT 1B)', () => {
  const cases: Array<[string, string, boolean?]> = [
    ['Bonjour, je suis la tutrice.', 'greet'],
    ['Salut !', 'greet'],
    ['Hello!', 'greet'],
    ['Oui, exactement.', 'agree'],
    ['Well done !', 'agree'],
    // §2C.5 seeds 7+11 : well-done + hesitating + present-board promus ;
    // think + point-board restent en repli (FAIL aux 2 seeds).
    ['Bravo pour cet exercice !', 'well-done'],
    ['Félicitations !', 'well-done'],
    ['Merci beaucoup.', 'thankful'],
    ['Non, attention à cette erreur.', 'head-shake'],
    ['Pourquoi le ciel est bleu ?', 'hesitating'],
    ['Regarde au tableau.', 'present-board'],
    ['Voici le résultat.', 'present-board'],
    ['Au revoir et à bientôt !', 'goodbye'],
  ];
  for (const [text, tag] of cases) {
    it(`« ${text} » → ${tag}`, () => {
      expect(beatForSegment(text, { rng: zero })?.tag).toBe(tag);
    });
  }

  it('tableau §2C.5 : present-board promu (orientBoard), point-board en repli', () => {
    expect(beatForSegment('Regarde au tableau.', { rng: zero })).toEqual({
      tag: 'present-board',
      orientBoard: true,
    });
  });

  it('beat simple sans orientBoard', () => {
    expect(beatForSegment('Merci.', { rng: zero })).toEqual({ tag: 'thankful', orientBoard: false });
  });

  it('promus ajoutés (think/point-board) : ?/tableau retrouvent leurs règles (§2C.5)', () => {
    // well-done déjà promu par défaut (seeds 7+11) : ne pousser que les
    // manquants et ne retirer qu'eux (pas de vidage global).
    PROMOTED_TIER_B.push('think', 'point-board');
    try {
      expect(beatForSegment('Bravo !', { rng: zero })?.tag).toBe('well-done');
      expect(beatForSegment('Pourquoi ?', { rng: zero })?.tag).toBe('think');
      expect(beatForSegment('Regarde au tableau.', { rng: zero })).toEqual({
        tag: 'point-board',
        orientBoard: true,
      });
    } finally {
      for (const t of ['think', 'point-board']) {
        const i = PROMOTED_TIER_B.indexOf(t);
        if (i >= 0) PROMOTED_TIER_B.splice(i, 1);
      }
    }
  });
});

describe('pas de répétition immédiate (C5 LOT 1B)', () => {
  it('nextBeat évite le précédent quand le RNG varie', () => {
    // BEAT_POOL §2B.4 : [gesturing2, presenting, encouraging]
    expect(nextBeat('gesturing2', seqRng([0, 0, 0.5]))).toBe('presenting');
  });

  it('RNG constant : abandonne après 8 essais (pas de boucle infinie)', () => {
    expect(nextBeat('gesturing2', zero)).toBe('gesturing2');
  });

  it('pickAvoid sort après 8 essais max', () => {
    expect(pickAvoid(['a', 'b'], 'a', seqRng([0, 0, 0.6]))).toBe('b');
  });

  it('pool singleton retourné tel quel', () => {
    expect(pickAvoid(['x'], 'x', zero)).toBe('x');
  });
});

describe('liste blanche automatique (C5 LOT 1B)', () => {
  it.each(['turn', 'turn-left', 'walk', 'walk-start', 'sad-walk', 'sit-idle', 'sit-talk', 'stand-up', 'bow', 'bow-informal'])(
    'exclu en auto : %s',
    (tag) => expect(isAutoAllowed(tag)).toBe(false)
  );

  it.each(['talk', 'explain', 'presenting', 'point-board', 'nod', 'think'])(
    'autorisé en auto : %s',
    (tag) => expect(isAutoAllowed(tag)).toBe(true)
  );

  it('tag inconnu refusé', () => {
    expect(isAutoAllowed('danse-macabre')).toBe(false);
  });
});

describe('pools adossés au catalogue réel (C5 LOT 1B)', () => {
  it('tous les beats sont auto-autorisés', () => {
    for (const tag of BEAT_POOL) expect(isAutoAllowed(tag)).toBe(true);
  });

  it('toutes les variantes de fond sont auto-autorisées', () => {
    for (const tag of BASE_POOL) expect(isAutoAllowed(tag)).toBe(true);
  });

  it('durées connues pour le retour tableau', () => {
    expect(clipDuration('point-board')).toBeCloseTo(3.2, 1);
    expect(clipDuration('present-board')).toBeCloseTo(2.8, 1);
    expect(clipDuration('danse-macabre')).toBeNull();
  });

  it('pool 45 s : encouraging + nod (§2B.4 : stretch-neck roll 28° exclu)', () => {
    expect(IDLE_LONG_POOL).toEqual(['encouraging', 'nod']);
  });
});

describe('politique §2.3 (mots-clés resserrés)', () => {
  it('« oui » ne propose plus thumbs-up (BLOQUÉ)', () => {
    expect(beatForSegment('Oui, bien, exactement.', { rng: zero })?.tag).not.toBe('thumbs-up');
  });

  it('« ? » : 1 beat sur 3 au plus ; hesitating promu par défaut (§2C.5)', () => {
    // hesitating promu (seeds 7+11) → règle « ? » active ; think reste
    // non promu (roll 23.3° aux 2 seeds) et ne sort qu'en renfort de test.
    expect(beatForSegment('Pourquoi ?', { rng: zero })?.tag).toBe('hesitating');
    PROMOTED_TIER_B.push('think');
    try {
      expect(beatForSegment('Pourquoi ?', { rng: zero })?.tag).toBe('think');
    } finally {
      PROMOTED_TIER_B.splice(PROMOTED_TIER_B.indexOf('think'), 1);
    }
  });

  it('« bonjour » : wave exclu (0,53 s < 1,6 s)', () => {
    expect(beatForSegment('Bonjour !', { rng: zero })?.tag).toBe('greet');
  });

  it('BEAT_POOL §2B.4 : Tier A sans dismissing (talk3/explain/gesturing en attente d\'audit)', () => {
    expect(BEAT_POOL).toEqual(['gesturing2', 'presenting', 'encouraging']);
  });
});

describe('GestureDirector — un seul salut par conversation (§2C.18)', () => {
  it('« bonjour » : salut tant qu’il n’est pas fait, rotation de beats ensuite', () => {
    const zero = () => 0;
    const first = beatForSegment('Bonjour, je suis ta tutrice.', { rng: zero });
    expect(['greet', 'hello', 'wave']).toContain(first?.tag);
    const later = beatForSegment('Bonjour à nouveau !', { rng: zero, greetingDone: true });
    expect(['greet', 'hello', 'wave']).not.toContain(later?.tag);
    expect(later).not.toBeNull();
  });

  it('§2C.26 : au 2e salut, signe de tête discret (nod), jamais un geste de bras ample', () => {
    const later = beatForSegment('Bonjour à nouveau !', { rng: () => 0, greetingDone: true });
    expect(later).toEqual({ tag: 'nod', orientBoard: false });
  });
});
