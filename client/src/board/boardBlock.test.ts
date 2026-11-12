// VOIX.1 (B1) — analyse du bloc tableau : bien formé, mal formé, trop long, coupé entre morceaux.
import { describe, it, expect } from 'vitest';
import { BoardParser, parseBoardBody, BOARD_LIMITS, type BoardEvent } from './boardBlock.js';

const GOOD = [
  'Regarde le tableau. ',
  '[board]\ntitre: La boucle for\n- Elle parcourt une liste.\n- Elle s\'arrête à la fin.\ncode:\nfor x in [1, 2]:\n    print(x)\n[/board]',
  ' Voilà.',
].join('');

function run(chunks: string[]): BoardEvent[] {
  const p = new BoardParser();
  const out: BoardEvent[] = [];
  for (const c of chunks) out.push(...p.write(c));
  out.push(...p.flush());
  return out;
}

function spoken(events: BoardEvent[]): string {
  return events.map((e) => (e.type === 'text' ? e.value : '')).join('');
}

function boards(events: BoardEvent[]) {
  return events.filter((e): e is Extract<BoardEvent, { type: 'board' }> => e.type === 'board').map((e) => e.block);
}

describe('bloc bien formé', () => {
  it('extrait le titre, les points et le code ; le texte parlé ne contient aucune trace du bloc', () => {
    const events = run([GOOD]);
    const [block] = boards(events);
    expect(block.title).toBe('La boucle for');
    expect(block.points).toEqual(['Elle parcourt une liste.', 'Elle s\'arrête à la fin.']);
    expect(block.code).toEqual(['for x in [1, 2]:', '    print(x)']);
    expect(spoken(events)).toBe('Regarde le tableau.  Voilà.');
    expect(spoken(events)).not.toMatch(/board|titre|code/i);
  });

  it('le texte est le même quel que soit le découpage en morceaux', () => {
    const reference = run([GOOD]);
    const oneByOne = run(GOOD.split(''));
    expect(spoken(oneByOne)).toBe(spoken(reference));
    expect(boards(oneByOne)).toEqual(boards(reference));
  });

  it('balise coupée entre deux morceaux (« [bo » + « ard] »)', () => {
    const events = run(['Avant [bo', 'ard]\ntitre: Test\n- Un point\n[/bo', 'ard] Après']);
    expect(boards(events)).toEqual([{ title: 'Test', points: ['Un point'], code: [] }]);
    expect(spoken(events)).toBe('Avant  Après');
  });

  it('majuscules acceptées dans la balise', () => {
    const events = run(['[BOARD]\ntitre: X\n[/BOARD]ok']);
    expect(boards(events)).toHaveLength(1);
    expect(spoken(events)).toBe('ok');
  });
});

describe('texte sans bloc', () => {
  it('un crochet qui n\'est pas une balise tableau reste du texte', () => {
    const events = run(['Une liste [1, 2] et [emotion:happy] ici.']);
    expect(boards(events)).toHaveLength(0);
    expect(spoken(events)).toBe('Une liste [1, 2] et [emotion:happy] ici.');
  });

  it('un crochet final en attente est émis à la fin du flux', () => {
    expect(spoken(run(['fin ['])) ).toBe('fin [');
  });
});

describe('bloc mal formé ou incomplet', () => {
  it('bloc sans contenu reconnu : ignoré, rien ne s\'affiche ni ne se lit', () => {
    const events = run(['Ok. [board]\nbla bla\n[/board] Fin.']);
    expect(boards(events)).toHaveLength(0);
    expect(spoken(events)).toBe('Ok.  Fin.');
  });

  it('bloc non fermé en fin de flux : ignoré sans erreur', () => {
    const events = run(['Ok. [board]\ntitre: Sans fin\n- point']);
    expect(boards(events)).toHaveLength(0);
    expect(spoken(events)).toBe('Ok. ');
  });

  it('bloc trop long sans fermeture : abandonné, le texte reprend', () => {
    const long = 'x'.repeat(BOARD_LIMITS.maxBlockChars + 50);
    const events = run([`Avant [board]\n${long}`, ' suite du texte']);
    expect(boards(events)).toHaveLength(0);
    expect(spoken(events)).toContain('Avant ');
    expect(spoken(events)).toContain(' suite du texte');
  });

  it('lignes inconnues ignorées, lignes vides ignorées', () => {
    const block = parseBoardBody('\n\nblabla\ntitre: Ok\n\n- un\n? autre\n');
    expect(block).toEqual({ title: 'Ok', points: ['un'], code: [] });
  });

  it('corps vide : null', () => {
    expect(parseBoardBody('   \n  ')).toBeNull();
  });
});

describe('bloc trop long : bornes', () => {
  it('titre : 40 caractères au plus, coupé proprement avec …', () => {
    const block = parseBoardBody('titre: ' + 'mot '.repeat(30));
    expect(block!.title.length).toBeLessThanOrEqual(BOARD_LIMITS.titleChars);
    expect(block!.title.endsWith('…')).toBe(true);
    expect(block!.title).not.toMatch(/\s…$/);
  });

  it('points : 5 au plus', () => {
    const block = parseBoardBody(Array.from({ length: 9 }, (_, i) => `- point ${i}`).join('\n'));
    expect(block!.points).toHaveLength(4);
    expect(block!.points[3]).toBe('point 3');
  });

  it('code : 8 lignes au plus, indentation conservée', () => {
    const body = ['code:', 'def f():', '    return 1', ...Array.from({ length: 10 }, (_, i) => `    # ${i}`)].join('\n');
    const block = parseBoardBody(body);
    expect(block!.code).toHaveLength(6);
    expect(block!.code[1]).toBe('    return 1');
  });

  it('code : lignes vides de tête et de queue retirées', () => {
    const block = parseBoardBody('code:\n\n  a = 1\n\n');
    expect(block!.code).toEqual(['  a = 1']);
  });
});
