// RAG.3 — OCR réel (Tesseract français, hors ligne) sur un PDF scanné fabriqué : page lue, page blanche écartée,
// confiance minimale respectée, aucune OCR sans demande. Pas de base de données nécessaire.
import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { extractFile } from './extract.js';
import { TesseractOcr } from './ocr.js';
import { makeScannedPdf } from './testFixtures.js';

const dir = mkdtempSync(join(tmpdir(), 'nexora-ocr-'));
const ocr = new TesseractOcr(70, 40);
afterAll(async () => { await ocr.close(); rmSync(dir, { recursive: true, force: true }); });

describe('RAG.3 — OCR des PDF scannés', () => {
  it('sans OCR : la page scannée est vide (comportement d’avant)', async () => {
    const file = join(dir, 'scan.pdf');
    writeFileSync(file, await makeScannedPdf([['Une relation est en troisième forme normale', 'si elle est en deuxième forme normale.']]));
    const ex = await extractFile(file, 'pdf');
    expect(ex.units[0].quality).toBe('empty');
    expect(ex.ocr).toBeUndefined();
  });

  it('avec OCR : texte reconnu, unité marquée OCR avec sa confiance ; page blanche écartée', async () => {
    const file = join(dir, 'scan2.pdf');
    writeFileSync(file, await makeScannedPdf([['Une relation est en troisième forme normale', 'si elle est en deuxième forme normale', 'et sans dépendance transitive.'], []]));
    const ex = await extractFile(file, 'pdf', { ocr });
    const [p1, p2] = ex.units;
    expect(p1.quality).toBe('ok');
    expect(p1.ocr?.confidence).toBeGreaterThanOrEqual(70);
    expect(p1.text.toLowerCase()).toContain('forme normale');
    expect(p2.quality).toBe('empty');
    expect(p2.ocr).toBeUndefined();
    expect(ex.ocr).toEqual([
      { label: 'p. 1', confidence: p1.ocr!.confidence, kept: true },
      expect.objectContaining({ label: 'p. 2', kept: false }),
    ]);
  }, 120_000);

  it('confiance minimale non atteinte : la page reste vide, la raison est donnée', async () => {
    const strict = new TesseractOcr(100, 40);
    try {
      const file = join(dir, 'scan3.pdf');
      writeFileSync(file, await makeScannedPdf([['Texte lisible mais confiance exigée à 100 pour ce test.']]));
      const ex = await extractFile(file, 'pdf', { ocr: strict });
      expect(ex.units[0].quality).toBe('empty');
      expect(ex.ocr?.[0]).toMatchObject({ kept: false, reason: expect.stringMatching(/confiance \d+ < 100/) });
    } finally { await strict.close(); }
  }, 120_000);
});
