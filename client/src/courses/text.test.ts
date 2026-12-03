import { describe, it, expect } from 'vitest';
import { documentMeta, formatSize, uploadSummary } from './text.js';
import type { CourseDocument } from './api.js';

describe('page Cours — textes', () => {
  it('dépôt : passages, pages vides, vecteurs en préparation', () => {
    const l = uploadSummary({ path: 'depot/a.pdf', action: 'new', status: 'partial', reason: null, units: 12, empty: ['p. 3', 'p. 9'], garbled: [], chunks: 20 }, true);
    expect(l[0]).toBe('Cours indexé : 20 passages sur 12 unités (pages, diapositives ou sections).');
    expect(l[1]).toBe('Sans texte (scan ou image, OCR désactivée) : p. 3, p. 9.');
    expect(l[2]).toMatch(/par les mots/);
  });
  it('scan sans texte : le dire clairement', () => {
    const l = uploadSummary({ path: 'depot/s.pdf', action: 'new', status: 'ignored', reason: 'aucun texte extractible (scan ou images ; pas d’OCR)', units: 2, empty: ['p. 1', 'p. 2'], garbled: [], chunks: 0 }, true);
    expect(l.join(' ')).toMatch(/ne pourra pas citer/);
    expect(l.join(' ')).not.toMatch(/vecteurs/);
  });
  it('fichier identique : rien de recalculé', () => {
    expect(uploadSummary({ path: 'x', action: 'unchanged', status: 'indexed', reason: null, units: 1, empty: [], garbled: [], chunks: 3 }, true)).toEqual(['Fichier identique à la version déjà indexée : rien n’a été recalculé.']);
  });
  it('ligne d’état et taille', () => {
    const d = { kind: 'pptx', chunks: 1, emptyUnits: ['diapo 2'], garbledUnits: [], pendingEmbeddings: 4, origin: 'upload', uploader: 'Prof' } as unknown as CourseDocument;
    expect(documentMeta(d)).toBe('PPTX · 1 passage · 1 sans texte · 4 vecteurs en attente · déposé par Prof');
    expect(documentMeta({ ...d, kind: 'pdf', emptyUnits: [], ocrUnits: [{ ref: 'p. 2', confidence: 86 }] } as typeof d)).toBe('PDF · 1 passage · 1 page lue par OCR · 4 vecteurs en attente · déposé par Prof');
    expect(formatSize(2.5 * 1024 * 1024)).toBe('2.5 Mo');
    expect(formatSize(300)).toBe('1 Ko');
  });
  it('RAG.3 : code (blocs, lignes) et OCR (pages lues, pages restées sans texte)', () => {
    const code = uploadSummary({ path: 'depot/main.py', action: 'new', status: 'indexed', reason: null, units: 7, empty: [], garbled: [], chunks: 7 }, false);
    expect(code[0]).toBe('Cours indexé : 7 passages sur 7 blocs de code (référence : lignes).');
    const scan = uploadSummary({ path: 'depot/s.pdf', action: 'new', status: 'partial', reason: null, units: 3, empty: ['p. 3'], garbled: [], chunks: 2,
      ocr: [{ label: 'p. 2', confidence: 86, kept: true }, { label: 'p. 3', confidence: 41, kept: false, reason: 'confiance 41 < 70' }] }, false);
    expect(scan).toContain('Lu par OCR (à relire) : p. 2 (confiance 86).');
    expect(scan).toContain('Sans texte utilisable, même après OCR : p. 3.');
  });
});
