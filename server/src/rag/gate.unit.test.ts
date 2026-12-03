// VERIF.3 — « pas de citation, pas de réponse » quand des passages ont été trouvés.
import { describe, it, expect } from 'vitest';
import { CITATION_FORMAT_EXAMPLE, CitationFilter, citationFewShot, CitedAnswerGate, WITHHELD_MESSAGE } from './tutor.js';

const run = (enabled: boolean, chunks: string[]) => {
  const g = new CitedAnswerGate(new CitationFilter(4), enabled);
  const sent = chunks.map((c) => g.push(c)).filter((x): x is string => x !== null);
  return { sent, end: g.finish(), cited: [...g.citations.cited] };
};

describe('CitedAnswerGate', () => {
  it('réponse sans citation (cas 5FN constaté) : rien n’est envoyé pendant la génération, puis message de retenue', () => {
    const r = run(true, ["[emotion:neutral] Une relation n'est pas en cinquième forme normale.", ' Les formes normales se terminent à la quatrième.']);
    expect(r.sent).toEqual([]);
    expect(r.end).toEqual({ text: WITHHELD_MESSAGE, withheld: true });
  });
  it('PERF.2 — citation en fin de réponse (coupée entre deux morceaux) : texte envoyé d’un coup à la citation, références retirées', () => {
    const r = run(true, ['[emotion:neutral] La 3FN interdit les dépendances transitives. [sou', 'rce:2]']);
    expect(r.sent).toEqual(['[emotion:neutral] La 3FN interdit les dépendances transitives.']);
    expect(r.end).toEqual({ text: null, withheld: false });
    expect(r.cited).toEqual([2]);
  });
  it('PERF.2 — citation au début : texte retenu envoyé d’un coup, puis la suite au fil de l’eau', () => {
    const r = run(true, ['[emotion:neutral] Le VLAN sépare', ' les domaines de diffusion [source:1].', ' Il se configure', ' sur le commutateur.']);
    expect(r.sent).toEqual(['[emotion:neutral] Le VLAN sépare les domaines de diffusion.', ' Il se configure', ' sur le commutateur.']);
    expect(r.end).toEqual({ text: null, withheld: false });
  });
  it('PERF.2 — citation au milieu : rien avant, tout le début à la citation, puis la suite', () => {
    const r = run(true, ['[emotion:neutral] Première phrase.', ' Deuxième phrase.', ' Troisième [source:3] phrase.', ' Fin.']);
    expect(r.sent).toEqual(['[emotion:neutral] Première phrase. Deuxième phrase. Troisième phrase.', ' Fin.']);
    expect(r.end.withheld).toBe(false);
    expect(r.cited).toEqual([3]);
  });
  it('PERF.2 — aucune citation : rien envoyé pendant la génération, abstention à la fin', () => {
    const r = run(true, ['[emotion:neutral] Une réponse', ' sans référence.']);
    expect(r.sent).toEqual([]);
    expect(r.end).toEqual({ text: WITHHELD_MESSAGE, withheld: true });
  });
  it('PERF.2 — citation invalide (numéro hors des passages) : jamais libérée, abstention', () => {
    const r = run(true, ['[emotion:neutral] Affirmation [source:7].', ' Suite.']);
    expect(r.sent).toEqual([]);
    expect(r.end).toEqual({ text: WITHHELD_MESSAGE, withheld: true });
  });
  it('seule une citation hors des passages fournis : retenue (citation invalide)', () => {
    const r = run(true, ['[emotion:neutral] Affirmation. [source:9]']);
    expect(r.end.withheld).toBe(true);
  });
  it('exemple de format du prompt recopié avec sa balise : retenue (constaté le 25/11 avec un ancien exemple)', () => {
    const r = run(true, ["[emotion:neutral] Une relation n'est pas en cinquième forme normale. ", CITATION_FORMAT_EXAMPLE]);
    expect(r.cited).toEqual([1]);
    expect(r.end.withheld).toBe(true);
  });
  it('échange d’exemple recopié (balise [source:1] comprise) : retenu', () => {
    const copied = citationFewShot()[1].content;
    const r = run(true, [copied]);
    expect(r.cited).toEqual([1]);
    expect(r.end.withheld).toBe(true);
  });
  it('échange d’exemple : sujet étranger aux cours, format [source:N] montré', () => {
    const [u, a] = citationFewShot();
    expect(u.role).toBe('user');
    expect(a.content).toMatch(/\[source:1\]/);
    expect(u.content).toMatch(/Exemple de format/);
  });
  it('garde désactivée (aucun passage, ou discussion de défi) : flux direct, rien de retenu', () => {
    const r = run(false, ['[emotion:happy] Bonjour', ' !']);
    expect(r.sent).toEqual(['[emotion:happy] Bonjour', ' !']);
    expect(r.end).toEqual({ text: null, withheld: false });
  });
});
