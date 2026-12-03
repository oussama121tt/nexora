// SYNC.4 — balises entre accents graves (`[emotion:happy]`) : ni « `` » affiché, ni lu par la voix.
import { describe, it, expect } from 'vitest';
import { TagParser, type TagEvent } from './TagParser.js';

function run(chunks: string[]): { text: string; tags: string[] } {
  const p = new TagParser();
  const ev: TagEvent[] = [];
  for (const c of chunks) ev.push(...p.write(c));
  ev.push(...p.flush());
  return {
    text: ev.filter((e): e is Extract<TagEvent, { type: 'text' }> => e.type === 'text').map((e) => e.value).join(''),
    tags: ev.filter((e): e is Extract<TagEvent, { type: 'tag' }> => e.type === 'tag').map((e) => `${e.kind}:${e.value}`),
  };
}

describe('TagParser : balises entre accents graves', () => {
  it('début de réponse et milieu de phrase : accents retirés, balises reconnues', () => {
    const r = run(['`[emotion:happy]` Bonjour `[gesture:nod]` !']);
    expect(r.text).toBe(' Bonjour  !');
    expect(r.tags).toEqual(['emotion:happy', 'gesture:nod']);
    expect(r.text).not.toContain('`');
  });

  it('flux découpé autour des accents', () => {
    const r = run(['Voici ', '`', '[emo', 'tion:sad]', '`', ' la suite.']);
    expect(r.text).toBe('Voici  la suite.');
    expect(r.tags).toEqual(['emotion:sad']);
  });

  it('code entre accents graves conservé, même collé à une balise', () => {
    expect(run(['La clé `id` reste.']).text).toBe('La clé `id` reste.');
    expect(run(['La clé `id`[emotion:happy] reste.']).text).toBe('La clé `id` reste.');
  });

  it('accent final sans balise : rendu à la fin du flux', () => {
    expect(run(['Fin `', 'x`']).text).toBe('Fin `x`');
    expect(run(['Fin `']).text).toBe('Fin `');
  });

  it('balise sans accents : comportement inchangé', () => {
    const r = run(['[emotion:happy] Bonjour']);
    expect(r.text).toBe(' Bonjour');
    expect(r.tags).toEqual(['emotion:happy']);
  });
});
