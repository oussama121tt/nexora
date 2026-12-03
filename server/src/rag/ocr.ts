// RAG.3 — OCR des pages de PDF sans texte extractible (scans, captures). Local et gratuit :
//   - rendu de la page en image : pdf.js + @napi-rs/canvas (binaire précompilé, Windows/Linux/macOS) ;
//   - reconnaissance : tesseract.js (WebAssembly), modèle français fourni par le paquet npm @tesseract.js-data/fra
//     (aucun téléchargement à l'exécution, aucun service payant).
// Une page lue par OCR est MARQUÉE comme telle (passages, rapport, page « Cours ») : l'OCR peut se tromper.
// Une page dont la confiance moyenne est sous le minimum reste « vide » : rien d'incertain n'est indexé en silence.

export interface OcrResult { text: string; confidence: number }

export interface OcrEngine {
  /** Confiance moyenne minimale (0 à 100) pour garder le texte d'une page. */
  readonly minConfidence: number;
  /** Nombre maximal de pages lues par OCR dans un même document. */
  readonly maxPages: number;
  recognize(png: Buffer): Promise<OcrResult>;
  close(): Promise<void>;
}

/**
 * Valeurs par défaut de PRUDENCE, non calibrées : 70 écarte les pages où Tesseract hésite beaucoup (schémas,
 * photos) ; chaque page lue est listée avec sa confiance dans le rapport, pour vérification humaine.
 */
export const OCR_DEFAULTS = { minConfidence: 70, maxPages: 40, scale: 2 } as const;

interface CanvasLike { width: number; height: number; toBuffer(mime: 'image/png'): Buffer }
interface CanvasAndContext { canvas: CanvasLike; context: unknown }

/** Fabrique de canevas pour pdf.js dans Node (pdf.js 4 attend sinon le paquet « canvas »). */
export async function napiCanvasFactory(): Promise<new () => { create(w: number, h: number): CanvasAndContext; reset(c: CanvasAndContext, w: number, h: number): void; destroy(c: CanvasAndContext): void }> {
  const { createCanvas } = await import('@napi-rs/canvas');
  return class NapiCanvasFactory {
    create(w: number, h: number): CanvasAndContext {
      const canvas = createCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
      return { canvas: canvas as unknown as CanvasLike, context: canvas.getContext('2d') };
    }
    reset(c: CanvasAndContext, w: number, h: number): void { c.canvas.width = Math.max(1, Math.ceil(w)); c.canvas.height = Math.max(1, Math.ceil(h)); }
    destroy(c: CanvasAndContext): void { c.canvas.width = 0; c.canvas.height = 0; }
  };
}

/** Moteur Tesseract (français). Le worker est créé au premier usage et réutilisé pour toutes les pages. */
export class TesseractOcr implements OcrEngine {
  private worker: Promise<{ recognize(img: Buffer): Promise<{ data: { text: string; confidence: number } }>; terminate(): Promise<unknown> }> | null = null;
  constructor(readonly minConfidence: number = OCR_DEFAULTS.minConfidence, readonly maxPages: number = OCR_DEFAULTS.maxPages, private readonly cachePath?: string) {}

  private start() {
    this.worker ??= (async () => {
      const { createWorker } = await import('tesseract.js');
      const fra = (await import('@tesseract.js-data/fra')).default as { langPath: string };
      // cachePath : copie décompressée du modèle (évite de le décompresser à chaque lancement).
      // Sans cachePath, tesseract.js écrirait fra.traineddata dans le dossier courant : copie gardée dans le
      // dossier temporaire du système.
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      return createWorker('fra', 1, { langPath: fra.langPath, gzip: true, cachePath: this.cachePath ?? join(tmpdir(), 'nexora-tesseract') } as never) as never;
    })();
    return this.worker;
  }

  async recognize(png: Buffer): Promise<OcrResult> {
    const w = await this.start();
    const r = await w.recognize(png);
    return { text: r.data.text ?? '', confidence: Number(r.data.confidence ?? 0) };
  }

  async close(): Promise<void> {
    if (!this.worker) return;
    const w = await this.worker.catch(() => null);
    this.worker = null;
    await w?.terminate();
  }
}

/** Texte OCR nettoyé : lignes vides multiples réduites, espaces de fin retirés. */
export function cleanOcrText(text: string): string {
  return text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
