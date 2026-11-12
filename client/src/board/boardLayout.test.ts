// VOIX.1 (B2) — retour à la ligne, mots-clés, réduction automatique, synchronisation ligne/phrase.
import { describe, it, expect } from 'vitest';
import { boardRows, tokenize, wrapTokens, layoutRows, TEXT_AREA, SIZES, type Measure } from './boardLayout.js';
import { BoardSchedule } from './boardSchedule.js';

// Mesure simple : largeur proportionnelle à la taille (sans canevas).
const measure: Measure = (text, size, mono) => text.length * size * (mono ? 0.6 : 0.5);

describe('lignes du bloc', () => {
  it('titre, points puis code, dans cet ordre ; code absent si vide', () => {
    expect(boardRows({ title: 'T', points: ['a', 'b'], code: ['x = 1'] })).toEqual([
      { kind: 'title', text: 'T' },
      { kind: 'point', text: 'a' },
      { kind: 'point', text: 'b' },
      { kind: 'code', lines: ['x = 1'] },
    ]);
    expect(boardRows({ title: '', points: [], code: [] })).toEqual([]);
  });
});

describe('mots-clés', () => {
  it('les mots entre ** sont marqués en rouge', () => {
    const tokens = tokenize('Une **boucle** répète');
    expect(tokens.map((t) => [t.text, t.red])).toEqual([['Une', false], ['boucle', true], ['répète', false]]);
  });
});

describe('retour à la ligne', () => {
  it('coupe aux mots, aucune ligne ne dépasse la largeur (sauf mot isolé trop long, coupé)', () => {
    const width = 400;
    const lines = wrapTokens(tokenize('un deux trois quatre cinq six sept huit neuf dix'), width, 40, measure);
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) {
      const w = line.reduce((acc, t, i) => acc + measure(t.text, 40, false) + (i ? measure(' ', 40, false) : 0), 0);
      expect(w).toBeLessThanOrEqual(width + 1e-6);
    }
    expect(lines.flat().map((t) => t.text).join(' ')).toBe('un deux trois quatre cinq six sept huit neuf dix');
  });

  it('un mot plus large que la zone est coupé en morceaux, sans perte de caractères', () => {
    const long = 'a'.repeat(60);
    const lines = wrapTokens([{ text: long, red: false }], 200, 40, measure);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.flat().map((t) => t.text).join('')).toBe(long);
  });
});

describe('réduction automatique', () => {
  const big = {
    title: 'Un titre de longueur raisonnable',
    points: Array.from({ length: 4 }, (_, i) => `Point numéro ${i + 1} : une phrase assez longue pour aller à la ligne.`),
    code: Array.from({ length: 6 }, (_, i) => `    valeur_${i} = compute(${i}, "texte")`),
  };

  it('contenu court : taille normale', () => {
    const layout = layoutRows(boardRows({ title: 'Court', points: ['Un point.'], code: [] }), measure);
    expect(layout.scale).toBe(1);
    expect(layout.overflow).toBe(false);
  });

  it('contenu maximal (4 points, 6 lignes de code) : réduit, rien ne déborde', () => {
    const layout = layoutRows(boardRows(big), measure);
    expect(layout.scale).toBeLessThan(1);
    expect(layout.scale).toBeGreaterThanOrEqual(SIZES.minScale);
    expect(layout.overflow).toBe(false);
    const bottoms = layout.placed.map((p) => p.y + ('lines' in p && p.kind !== 'code' ? p.lines.length * p.lineHeight : p.kind === 'code' ? p.boxHeight : 0));
    for (const b of bottoms) expect(b).toBeLessThanOrEqual(TEXT_AREA.bottom + 1e-6);
  });

  it('le texte reste dans la moitié droite (la tutrice occupe la gauche)', () => {
    const layout = layoutRows(boardRows(big), measure);
    for (const p of layout.placed) expect(p.x).toBeGreaterThanOrEqual(TEXT_AREA.left);
  });

  it('lignes de code : jamais coupées, la taille baisse si elles sont trop larges', () => {
    const wide = { title: '', points: [], code: ['x'.repeat(200)] };
    const layout = layoutRows(boardRows(wide), measure);
    expect(layout.scale).toBeLessThan(1);
    const code = layout.placed.find((p) => p.kind === 'code')!;
    expect(code.kind === 'code' && code.lines).toEqual(['x'.repeat(200)]);
  });

  it('au plus petit facteur, un contenu anormal est signalé (overflow)', () => {
    const giant = { title: 'T', points: Array.from({ length: 60 }, () => 'mot '.repeat(40)), code: [] };
    const layout = layoutRows(boardRows(giant), measure);
    expect(layout.scale).toBe(SIZES.minScale);
    expect(layout.overflow).toBe(true);
  });
});

describe('synchronisation ligne / phrase', () => {
  it('la ligne k apparaît au début de la phrase k', () => {
    const s = new BoardSchedule();
    s.reset();
    expect(s.setRows(3)).toEqual([]);
    expect(s.onSentenceStart()).toEqual([0]);
    expect(s.onSentenceStart()).toEqual([1]);
    expect(s.onSentenceStart()).toEqual([2]);
    expect(s.onSentenceStart()).toEqual([]);
  });

  it('bloc reçu après des phrases déjà commencées : les lignes déjà couvertes apparaissent tout de suite', () => {
    const s = new BoardSchedule();
    s.reset();
    s.onSentenceStart();
    s.onSentenceStart();
    expect(s.setRows(4)).toEqual([0, 1]);
    expect(s.onSentenceStart()).toEqual([2]);
  });

  it('fin de parole : les lignes sans phrase correspondante apparaissent', () => {
    const s = new BoardSchedule();
    s.reset();
    s.setRows(5);
    s.onSentenceStart();
    expect(s.flushAll()).toEqual([1, 2, 3, 4]);
    expect(s.flushAll()).toEqual([]);
  });

  it('sans bloc : rien à montrer', () => {
    const s = new BoardSchedule();
    s.reset();
    s.onSentenceStart();
    expect(s.flushAll()).toEqual([]);
  });

  it('nouvelle réponse : le compteur repart de zéro', () => {
    const s = new BoardSchedule();
    s.reset();
    s.setRows(2);
    s.onSentenceStart();
    s.reset();
    expect(s.setRows(2)).toEqual([]);
    expect(s.onSentenceStart()).toEqual([0]);
  });
});

describe('FIX.2b — code au tableau 3D', () => {
  it('au plus 5 lignes affichées ; au-delà, 4 lignes puis « … »', () => {
    const rows = boardRows({ title: '', points: [], code: ['a', 'b', 'c', 'd', 'e', 'f'] });
    const code = rows.find((r) => r.kind === 'code');
    expect(code && code.kind === 'code' ? code.lines : []).toEqual(['a', 'b', 'c', 'd', '…']);
    const short = boardRows({ title: '', points: [], code: ['a', 'b', 'c', 'd', 'e'] });
    expect(short[0]).toEqual({ kind: 'code', lines: ['a', 'b', 'c', 'd', 'e'] });
  });

  it('le code fait au moins 80 % de la taille des points', async () => {
    const { SIZES } = await import('./boardLayout.js');
    expect(SIZES.code).toBeGreaterThanOrEqual(0.8 * SIZES.point);
  });
});
