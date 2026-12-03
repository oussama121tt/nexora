// RAG.1 — extraction (PDF, PPTX, DOCX générés pour le test), qualité, découpage.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { makeDocx, makePdf, makePptx } from './testFixtures.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFile, quality, sectionsFromHtml, slideText } from './extract.js';
import { CHUNK_MAX, chunkUnit, isCodeBlock, isHeading } from './chunk.js';

const LONG = 'Une relation est en troisième forme normale si elle est en deuxième forme normale et si aucun attribut non clé ne dépend transitivement de la clé.';

describe('RAG.1 — extraction', () => {
  let dir = '';
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'rag-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  // SYNC.2 : 20 s — le premier chargement de pdfjs dépasse 5 s quand toute la suite tourne en parallèle.
  it('PDF : une unité par page physique, page vide signalée, numéro de page imprimé retiré', async () => {
    const f = join(dir, 'cours.pdf');
    writeFileSync(f, makePdf([['Normalisation', LONG, '1'], [], ['Jointures', `${LONG} Les jointures relient deux tables.`]]));
    const ex = await extractFile(f, 'pdf');
    expect(ex.units.map((u) => [u.label, u.quality])).toEqual([['p. 1', 'ok'], ['p. 2', 'empty'], ['p. 3', 'ok']]);
    expect(ex.units[0].text).toContain('troisième forme normale');
    expect(ex.units[0].text.split('\n')).not.toContain('1');
  }, 20_000);

  it('PPTX : ordre de presentation.xml, titre, numéro de diapositive ignoré', async () => {
    const f = join(dir, 'cours.pptx');
    writeFileSync(f, await makePptx([{ title: 'Introduction', body: [LONG] }, { title: 'Suite', body: ['Deuxième diapositive : les dépendances fonctionnelles et leurs propriétés.'] }]));
    const ex = await extractFile(f, 'pptx');
    expect(ex.units.map((u) => [u.label, u.title])).toEqual([['diapo 1', 'Introduction'], ['diapo 2', 'Suite']]);
    expect(ex.units[0].text).not.toContain('‹#›');
  });

  it('DOCX : sections par titre, référence par section (pas de numéro de page)', async () => {
    const f = join(dir, 'td.docx');
    writeFileSync(f, await makeDocx([{ p: 'Consignes générales du TD, à lire avant de commencer les exercices.' }, { h: 'Exercice 1' }, { p: LONG }]));
    const ex = await extractFile(f, 'docx');
    expect(ex.units.map((u) => u.label)).toEqual(['début du document', 'section « Exercice 1 »']);
    expect(ex.units.every((u) => u.ref === 'section')).toBe(true);
  });

  it('qualité : vide, mal extrait, correct', () => {
    expect(quality('  12 ')).toBe('empty');
    expect(quality('(cid:12)(cid:13)(cid:14)(cid:15)(cid:16)(cid:17)(cid:18)(cid:19)(cid:20) abc')).toBe('garbled');
    expect(quality(''.repeat(20))).toBe('garbled');
    expect(quality(LONG)).toBe('ok');
  });

  it('PPTX et DOCX : fonctions de lecture', () => {
    expect(slideText('<p:sp><p:ph type="title"/><a:p><a:t>T&amp;D</a:t></a:p></p:sp><p:sp><a:p><a:t>corps</a:t></a:p></p:sp>')).toEqual({ title: 'T&D', text: 'T&D\ncorps' });
    expect(sectionsFromHtml('<p>intro</p><h2>A</h2><ul><li>x</li></ul>')).toEqual([{ title: null, text: 'intro' }, { title: 'A', text: 'A\n\n- x' }]);
  });
});

describe('RAG.1 — découpage', () => {
  const unit = (text: string) => ({ ref: 'page' as const, index: 1, label: 'p. 1', title: null, text, quality: 'ok' as const });

  it('titres et code reconnus', () => {
    expect(isHeading('2.1 Les jointures')).toBe(true);
    expect(isHeading('NORMALISATION')).toBe(true);
    expect(isHeading('Une phrase normale qui se termine.')).toBe(false);
    expect(isCodeBlock('for (i = 0; i < n; i++) {\n  s += i;\n}')).toBe(true);
  });

  it('passages ≤ maximum, titre de section gardé en contexte, chevauchement limité', () => {
    const paras = Array.from({ length: 8 }, (_, i) => `Paragraphe ${i + 1}. ${LONG}`);
    const out = chunkUnit(unit(`1. Normalisation\n\n${paras.join('\n\n')}`));
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((p) => p.text.length <= CHUNK_MAX + 210)).toBe(true);
    expect(out.every((p) => p.heading === '1. Normalisation')).toBe(true);
    // Le passage suivant reprend au plus une phrase du précédent.
    const tail = out[0].text.split(/(?<=[.!?])\s+/).pop()!;
    expect(out[1].text.startsWith(tail)).toBe(true);
  });

  it('exemple de code gardé entier s’il tient', () => {
    const code = Array.from({ length: 30 }, (_, i) => `  x${i} = x${i - 1} + 1;`).join('\n');
    const out = chunkUnit(unit(`Exemple\n\n${LONG}\n\n${code}`));
    expect(out.some((p) => p.text.includes(code))).toBe(true);
  });

  it('unité vide : aucun passage', () => {
    expect(chunkUnit({ ...unit(''), quality: 'empty' })).toEqual([]);
  });
});
