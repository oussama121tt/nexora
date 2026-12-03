// RAG.3 — fichiers de code : blocs logiques, plages de lignes exactes, décodage.
import { describe, it, expect } from 'vitest';
import { CODE_UNIT_MAX, blockTitle, codeQuality, codeUnits, decodeText, kindOf } from './extract.js';
import { chunkUnit } from './chunk.js';

const py = [
  '"""Exercices sur les listes."""',
  'import math',
  '',
  '# Moyenne d\'une liste',
  'def moyenne(notes):',
  '    """Retourne la moyenne."""',
  '    return sum(notes) / len(notes)',
  '',
  '@staticmethod',
  'def carre(x):',
  '    return x * x',
  '',
  'class Pile:',
  '    def __init__(self):',
  '        self.items = []',
].join('\n');

describe('RAG.3 — code', () => {
  it('extensions : code seulement si demandé ; formats de document inchangés', () => {
    expect(kindOf('.py', { code: false })).toBeNull();
    expect(kindOf('.PY', { code: true })).toBe('code');
    expect(kindOf('.sql', { code: true })).toBe('code');
    expect(kindOf('.pdf', { code: false })).toBe('pdf');
    expect(kindOf('.exe', { code: true })).toBeNull();
  });

  it('Python : un bloc par fonction ou classe quand le fichier est long, commentaires et décorateurs gardés avec leur bloc', () => {
    // Fichier long : chaque bloc dépasse la moitié de la taille d'une unité, ils ne sont donc pas regroupés.
    const pad = (n: number) => Array.from({ length: n }, (_, i) => `    x${i} = ${i}  # ligne de remplissage pour le test`).join('\n');
    const long = ['# Moyenne', 'def moyenne(notes):', pad(15), '', '@staticmethod', 'def carre(x):', pad(15), '', 'class Pile:', pad(15)].join('\n');
    const units = codeUnits(long, 'python');
    expect(units.map((u) => u.title)).toEqual(['moyenne', 'carre', 'Pile']);
    expect(units[0].text.startsWith('# Moyenne\ndef moyenne')).toBe(true);
    expect(units[1].text.startsWith('@staticmethod\ndef carre')).toBe(true);
    // Les plages annoncées correspondent exactement aux lignes du fichier.
    const lines = long.split('\n');
    for (const u of units) {
      const m = u.label.match(/^l\. (\d+)(?:–(\d+))?$/)!;
      const from = Number(m[1]); const to = Number(m[2] ?? m[1]);
      expect(lines.slice(from - 1, to).join('\n')).toBe(u.text);
    }
  });

  it('petit fichier : regroupé en une seule unité, plage exacte', () => {
    const units = codeUnits(py, 'python');
    expect(units).toHaveLength(1);
    expect(units[0].label).toBe('l. 1–15');
    expect(units[0].ref).toBe('lines');
  });

  it('SQL : coupe après chaque fin d’instruction, titre = objet créé', () => {
    const sql = ['CREATE TABLE etudiant (', '  id INT PRIMARY KEY,', '  nom VARCHAR(80)', ');', '', 'SELECT nom FROM etudiant WHERE id = 1;'].join('\n');
    expect(blockTitle('CREATE TABLE etudiant (\n id INT\n);', 'sql')).toBe('CREATE TABLE etudiant');
    const big = Array.from({ length: 30 }, (_, i) => `INSERT INTO etudiant VALUES (${i}, 'Nom numéro ${i} avec un texte assez long');`).join('\n');
    const units = codeUnits(`${sql}\n${big}`, 'sql');
    expect(units.length).toBeGreaterThan(1);
    expect(units.every((u) => u.text.length <= CODE_UNIT_MAX)).toBe(true);
    expect(units[0].text.startsWith('CREATE TABLE etudiant')).toBe(true);
  });

  it('Java : coupe quand les accolades reviennent au niveau 0', () => {
    const body = Array.from({ length: 15 }, (_, i) => `    int v${i} = ${i}; // initialisation de la variable numéro ${i}`).join('\n');
    const java = `public class A {\n${body}\n}\n\npublic class B {\n${body}\n}`;
    const units = codeUnits(java, 'java');
    expect(units.map((u) => u.title)).toEqual(['A', 'B']);
  });

  it('un bloc trop long est coupé ligne par ligne, jamais au milieu d’une ligne', () => {
    const long = ['def f():', ...Array.from({ length: 80 }, (_, i) => `    a${i} = "${'x'.repeat(30)}"`)].join('\n');
    const units = codeUnits(long, 'python');
    expect(units.length).toBeGreaterThan(1);
    expect(units.every((u) => u.text.length <= CODE_UNIT_MAX)).toBe(true);
    expect(units.map((u) => u.text).join('\n')).toBe(long);
  });

  it('un passage par unité de code (plage exacte), titre en contexte', () => {
    const [u] = codeUnits(py, 'python');
    expect(chunkUnit(u)).toEqual([{ heading: u.title, text: u.text }]);
  });

  it('qualité : symboles acceptés, fichier quasi vide ignoré', () => {
    expect(codeQuality('SELECT * FROM t WHERE a = 1 AND b <> 2;')).toBe('ok');
    expect(codeQuality('x = 1')).toBe('empty');
  });

  it('décodage : UTF-8, sinon Windows-1252 ; BOM et fins de ligne Windows retirés', () => {
    expect(decodeText(new TextEncoder().encode('﻿print("é")\r\n'))).toBe('print("é")\n');
    expect(decodeText(new Uint8Array([0x70, 0x72, 0x69, 0x6e, 0x74, 0x28, 0x22, 0xe9, 0x22, 0x29]))).toBe('print("é")');
  });
});
