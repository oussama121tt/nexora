// RAG.1 — extraction du texte des cours, avec une référence FIABLE selon le type :
//   PDF  → page (numéro physique de la page dans le fichier, jamais un numéro imprimé deviné) ;
//   PPTX → diapositive (ordre de présentation de presentation.xml) ;
//   DOCX → section (titre de la section ; le format n'a pas de pages fiables hors traitement de texte).
// Chaque unité reçoit un diagnostic de qualité : vide (texte absent : image, scan…) ou mal extraite (caractères
// illisibles). RAG.3 : OCR facultatif des pages de PDF sans texte (ocr.ts) ; sans OCR, ces pages ne sont pas
// disponibles pour le RAG, et le rapport le dit.
import { readFile } from 'node:fs/promises';
import { OCR_DEFAULTS, cleanOcrText, napiCanvasFactory, type OcrEngine } from './ocr.js';
import JSZip from 'jszip';
import mammoth from 'mammoth';

export type DocKind = 'pdf' | 'docx' | 'pptx' | 'code';
export type RefKind = 'page' | 'slide' | 'section' | 'lines';
export type Quality = 'ok' | 'empty' | 'garbled';

export interface Unit {
  ref: RefKind;
  /** Numéro de page ou de diapositive (1…n), ordinal de section. */
  index: number;
  /** Référence affichée : « p. 3 », « diapo 5 », « section « Jointures » ». */
  label: string;
  /** Titre connu de l'unité (titre de diapositive ou de section), sinon null. */
  title: string | null;
  text: string;
  quality: Quality;
  /** RAG.3 — texte obtenu par OCR (page scannée), avec la confiance moyenne de Tesseract (0 à 100). */
  ocr?: { confidence: number };
}

export interface Extraction {
  kind: DocKind;
  units: Unit[];
  /** RAG.3 — pages soumises à l'OCR : gardées (ok) ou écartées (confiance trop basse, texte vide, limite atteinte). */
  ocr?: Array<{ label: string; confidence: number | null; kept: boolean; reason?: string }>;
}

export interface ExtractOptions {
  /** OCR des pages sans texte (PDF seulement). Absent : aucune OCR (comportement d'avant). */
  ocr?: OcrEngine;
}

export const SUPPORTED: Record<string, DocKind> = { '.pdf': 'pdf', '.docx': 'docx', '.pptx': 'pptx' };

/**
 * RAG.3 — fichiers de code (dépôt enseignant toujours ; dossier de cours avec `rag:ingest -- --code`).
 * Référence : plage de lignes (« l. 12–40 »), exacte puisque le fichier n'est pas transformé.
 */
export const CODE_LANGS: Record<string, string> = {
  '.py': 'python', '.sql': 'sql', '.java': 'java', '.c': 'c', '.h': 'c', '.php': 'php', '.js': 'javascript', '.html': 'html', '.css': 'css',
};

/** Type d'un fichier selon son extension ; les fichiers de code seulement si `code` est vrai. */
export function kindOf(ext: string, opts: { code: boolean }): DocKind | null {
  const e = ext.toLowerCase();
  if (SUPPORTED[e]) return SUPPORTED[e];
  if (opts.code && CODE_LANGS[e]) return 'code';
  return null;
}

/** Diagnostic d'une unité de texte extraite. */
export function quality(text: string): Quality {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 40) return 'empty';
  const letters = (compact.match(/\p{L}/gu) ?? []).length;
  const bad = (compact.match(/[�-]/gu) ?? []).length + (text.match(/\(cid:\d+\)/g) ?? []).length * 5;
  // Texte « mal extrait » : polices sans table Unicode (cid, zone privée, caractères de remplacement) ou très peu de lettres.
  if (bad / compact.length > 0.05 || letters / compact.length < 0.45) return 'garbled';
  return 'ok';
}

// Caractères de contrôle (dont NUL, refusé par PostgreSQL) retirés ; tabulations et retours à la ligne gardés.
// eslint-disable-next-line no-control-regex -- retrait volontaire des caractères de contrôle
const clean = (s: string) => s.normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\u00A0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// ---------- PDF ----------
interface PdfItem { str: string; transform: number[]; hasEOL?: boolean; height?: number }

/**
 * Reconstitue les lignes d'une page à partir des fragments positionnés de pdf.js. Deux passes : on mesure d'abord
 * l'interligne habituel de la page (médiane), puis un écart nettement plus grand marque un nouveau paragraphe.
 * Une ligne isolée faite seulement d'un numéro (numéro de page imprimé) est retirée.
 */
export function linesFromItems(items: PdfItem[]): string {
  const lines: Array<{ text: string; y: number }> = [];
  let cur: { text: string; y: number } | null = null;
  for (const it of items) {
    const y = it.transform[5];
    if (cur && Math.abs(y - cur.y) > 2) { lines.push(cur); cur = null; }
    if (!cur) cur = { text: '', y };
    cur.text += it.str;
    if (it.hasEOL) { lines.push(cur); cur = null; }
  }
  if (cur) lines.push(cur);
  const kept = lines.filter((l) => l.text.trim() !== '' && !/^\s*\d{1,3}\s*$/.test(l.text));
  const gaps = kept.slice(1).map((l, i) => Math.abs(kept[i].y - l.y)).filter((g) => g > 0).sort((a, b) => a - b);
  const usual = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
  const out: string[] = [];
  kept.forEach((l, i) => {
    if (i > 0 && usual && Math.abs(kept[i - 1].y - l.y) > usual * 1.5) out.push('');
    out.push(l.text);
  });
  return clean(out.join('\n'));
}

async function extractPdf(data: Uint8Array, opts: ExtractOptions = {}): Promise<{ units: Unit[]; ocr?: Extraction['ocr'] }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const CanvasFactory = opts.ocr ? await napiCanvasFactory() : undefined;
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false, useSystemFonts: false, disableFontFace: true, verbosity: 0, ...(CanvasFactory ? { CanvasFactory } : {}) } as never).promise;
  const units: Unit[] = [];
  const ocrLog: NonNullable<Extraction['ocr']> = [];
  try {
    for (let p = 1; p <= doc.numPages; p += 1) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const text = linesFromItems(content.items.flatMap((i) => ('str' in i ? [i as PdfItem] : [])));
      const unit: Unit = { ref: 'page', index: p, label: `p. ${p}`, title: null, text, quality: quality(text) };
      // RAG.3 — page vide ou mal extraite : rendue en image puis lue par OCR, si demandé.
      if (opts.ocr && CanvasFactory && unit.quality !== 'ok') {
        if (ocrLog.length >= opts.ocr.maxPages) {
          ocrLog.push({ label: unit.label, confidence: null, kept: false, reason: `limite de ${opts.ocr.maxPages} pages OCR par document` });
        } else {
          const viewport = page.getViewport({ scale: OCR_DEFAULTS.scale });
          const factory = new CanvasFactory();
          const c = factory.create(viewport.width, viewport.height);
          try {
            await page.render({ canvasContext: c.context as never, viewport } as never).promise;
            const r = await opts.ocr.recognize(c.canvas.toBuffer('image/png'));
            const t = cleanOcrText(r.text);
            const q = quality(t);
            const kept = q === 'ok' && r.confidence >= opts.ocr.minConfidence;
            ocrLog.push({ label: unit.label, confidence: Math.round(r.confidence), kept, ...(kept ? {} : { reason: q !== 'ok' ? 'texte reconnu vide ou illisible' : `confiance ${Math.round(r.confidence)} < ${opts.ocr.minConfidence}` }) });
            if (kept) Object.assign(unit, { text: t, quality: q, ocr: { confidence: Math.round(r.confidence) } });
          } catch (e) {
            ocrLog.push({ label: unit.label, confidence: null, kept: false, reason: `OCR impossible : ${(e as Error).message.slice(0, 120)}` });
          } finally {
            factory.destroy(c);
          }
        }
      }
      units.push(unit);
      page.cleanup();
    }
  } finally {
    await doc.destroy();
  }
  return { units, ...(opts.ocr ? { ocr: ocrLog } : {}) };
}

// ---------- PPTX ----------
const xmlText = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** Texte d'une diapositive : un paragraphe <a:p> par ligne ; titre = forme de type title/ctrTitle. */
export function slideText(xml: string): { title: string | null; text: string } {
  let title: string | null = null;
  const lines: string[] = [];
  for (const sp of xml.split(/<p:sp>|<p:sp /).slice(1)) {
    // Numéro de diapositive, date, pied de page : pas du contenu de cours.
    if (/<p:ph[^>]*type="(sldNum|dt|ftr)"/.test(sp)) continue;
    const isTitle = /<p:ph[^>]*type="(title|ctrTitle)"/.test(sp);
    const paras = sp.split(/<a:p>|<a:p /).slice(1).map((p) => xmlText([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('')).trim()).filter(Boolean);
    if (isTitle && !title && paras.length) title = paras.join(' ');
    else lines.push(...paras);
  }
  return { title, text: clean([title, ...lines.filter((l) => l !== '‹#›')].filter(Boolean).join('\n')) };
}

async function extractPptx(data: Uint8Array): Promise<Unit[]> {
  const zip = await JSZip.loadAsync(data);
  const pres = (await zip.file('ppt/presentation.xml')?.async('string')) ?? '';
  const rels = (await zip.file('ppt/_rels/presentation.xml.rels')?.async('string')) ?? '';
  const target = new Map([...rels.matchAll(/<Relationship [^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g)].map((m) => [m[1], m[2]]));
  // Ordre de présentation (sldIdLst), pas l'ordre des noms de fichiers.
  let order = [...pres.matchAll(/<p:sldId [^>]*r:id="([^"]+)"/g)].map((m) => target.get(m[1])).filter((t): t is string => Boolean(t)).map((t) => `ppt/${t.replace(/^\/?ppt\//, '')}`);
  if (!order.length) order = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort((a, b) => Number(a.match(/\d+/g)!.pop()) - Number(b.match(/\d+/g)!.pop()));
  const units: Unit[] = [];
  for (let i = 0; i < order.length; i += 1) {
    const xml = (await zip.file(order[i])?.async('string')) ?? '';
    const { title, text } = slideText(xml);
    units.push({ ref: 'slide', index: i + 1, label: `diapo ${i + 1}`, title, text, quality: quality(text) });
  }
  return units;
}

// ---------- DOCX ----------
/** Sections d'un document HTML produit par mammoth : un titre (h1–h6) ouvre une section. */
export function sectionsFromHtml(html: string): Array<{ title: string | null; text: string }> {
  const sections: Array<{ title: string | null; parts: string[] }> = [{ title: null, parts: [] }];
  const blocks = html.split(/(?=<(?:h[1-6]|p|li|pre|tr)\b)/);
  for (const b of blocks) {
    const text = xmlText(b.replace(/<br\s*\/?>/g, '\n').replace(/<\/t[dh]>/g, ' | ').replace(/<[^>]+>/g, '')).trim();
    if (!text) continue;
    if (/^<h[1-6]\b/.test(b)) sections.push({ title: text.replace(/\s+/g, ' '), parts: [] });
    else sections[sections.length - 1].parts.push(/^<li\b/.test(b) ? `- ${text}` : text);
  }
  return sections.filter((s) => s.title || s.parts.length).map((s) => ({ title: s.title, text: clean([s.title, ...s.parts].filter(Boolean).join('\n\n')) }));
}

async function extractDocx(data: Uint8Array): Promise<Unit[]> {
  const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(data) });
  return sectionsFromHtml(value).map((s, i) => ({
    ref: 'section' as const, index: i + 1,
    label: s.title ? `section « ${s.title.slice(0, 80)} »` : (i === 0 ? 'début du document' : `section ${i + 1}`),
    title: s.title, text: s.text, quality: quality(s.text),
  }));
}

// ---------- Code ----------
/** Taille d'une unité de code (caractères) : une unité = un passage, pour que la plage de lignes reste exacte. */
export const CODE_UNIT_MAX = 1200;

/** Décodage : UTF-8 si valide, sinon Windows-1252 (fichiers enregistrés sous Windows). BOM retiré. */
export function decodeText(data: Uint8Array): string {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { text = new TextDecoder('windows-1252').decode(data); }
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Qualité d'une unité de code : les symboles sont normaux ; seuls le vide et les caractères illisibles comptent. */
export function codeQuality(text: string): Quality {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 20) return 'empty';
  const bad = (compact.match(/[\uFFFD\uE000-\uF8FF]/gu) ?? []).length;
  return bad / compact.length > 0.05 ? 'garbled' : 'ok';
}

/** Début d'un bloc de premier niveau (on ne coupe qu'à ces endroits quand c'est possible). */
function startsBlock(line: string, lang: string): boolean {
  if (lang === 'python') return /^(def |async def |class |@|if __name__)/.test(line);
  return false;
}

/** Nom affiché d'un bloc : fonction, classe, table… ou première ligne utile. */
export function blockTitle(block: string, lang: string): string | null {
  const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
  const patterns = lang === 'python'
    ? [/^(?:async\s+)?def\s+(\w+)/, /^class\s+(\w+)/]
    : lang === 'sql'
      ? [/^(create\s+(?:or\s+replace\s+)?(?:table|view|index|procedure|function|trigger)\s+(?:if\s+not\s+exists\s+)?[\w."`]+)/i, /^((?:select|insert|update|delete|alter|drop)\b.{0,40})/i]
      : [/\b(?:class|interface|enum)\s+(\w+)/, /^(?:public|private|protected|static|function|\w+[\s*]+)+(\w+)\s*\([^;]*$/];
  for (const l of lines) for (const re of patterns) { const m = l.match(re); if (m) return m[1].replace(/\s+/g, ' ').slice(0, 80); }
  const first = lines.find((l) => !/^(#|--|\/\/|\/\*|\*|<!--)/.test(l)) ?? lines[0];
  return first ? first.slice(0, 80) : null;
}

/**
 * Blocs logiques d'un fichier de code, avec leurs numéros de ligne (1 = première ligne) :
 * Python → avant chaque def/class/décorateur de premier niveau ; SQL → après chaque « ; » de fin d'instruction ;
 * autres langages → quand les accolades reviennent au niveau 0 sur une ligne. Les blocs sont ensuite regroupés
 * jusqu'à CODE_UNIT_MAX, et un bloc trop long est coupé ligne par ligne.
 */
export function codeUnits(text: string, lang: string): Unit[] {
  const lines = text.split('\n');
  const blocks: Array<{ from: number; to: number }> = [];
  let start = 0;
  let depth = 0;
  const cut = (end: number) => { if (end > start) blocks.push({ from: start, to: end }); start = end; };
  lines.forEach((line, i) => {
    if (i > start && startsBlock(line, lang)) {
      // Les commentaires et décorateurs juste au-dessus restent avec le bloc qu'ils annoncent.
      let j = i;
      while (j - 1 >= start && /^(#|@)/.test(lines[j - 1])) j--;
      if (j > start) cut(j);
    }
    if (lang === 'sql') { if (/;\s*(--.*)?$/.test(line)) cut(i + 1); return; }
    if (lang !== 'python') {
      const opens = (line.match(/\{/g) ?? []).length; const closes = (line.match(/\}/g) ?? []).length;
      const before = depth;
      depth = Math.max(0, depth + opens - closes);
      if (before > 0 && depth === 0) cut(i + 1);
    }
  });
  cut(lines.length);
  // Découpe des blocs trop longs, puis regroupement des petits blocs voisins.
  const sized: Array<{ from: number; to: number }> = [];
  for (const b of blocks) {
    let from = b.from; let size = 0;
    for (let i = b.from; i < b.to; i++) {
      const len = lines[i].length + 1;
      if (size + len > CODE_UNIT_MAX && i > from) { sized.push({ from, to: i }); from = i; size = 0; }
      size += len;
    }
    sized.push({ from, to: b.to });
  }
  const groups: Array<{ from: number; to: number }> = [];
  const len = (g: { from: number; to: number }) => lines.slice(g.from, g.to).join('\n').length;
  for (const b of sized) {
    const last = groups[groups.length - 1];
    if (last && len({ from: last.from, to: b.to }) <= CODE_UNIT_MAX) last.to = b.to; else groups.push({ ...b });
  }
  const units: Unit[] = [];
  for (const g of groups) {
    // Lignes vides en tête et en fin exclues de la plage annoncée.
    let a = g.from; let z = g.to;
    while (a < z && !lines[a].trim()) a++;
    while (z > a && !lines[z - 1].trim()) z--;
    if (a >= z) continue;
    // Indentation de la première ligne GARDÉE (contrairement à clean) : le texte reste identique aux lignes du fichier.
    // eslint-disable-next-line no-control-regex -- retrait volontaire des caractères de contrôle
    const body = lines.slice(a, z).join('\n').normalize('NFC').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trimEnd();
    if (!body) continue;
    const label = a + 1 === z ? `l. ${a + 1}` : `l. ${a + 1}–${z}`;
    units.push({ ref: 'lines', index: a + 1, label, title: blockTitle(body, lang), text: body, quality: codeQuality(body) });
  }
  return units;
}

export async function extractFile(path: string, kind: DocKind, opts: ExtractOptions = {}): Promise<Extraction> {
  const data = new Uint8Array(await readFile(path));
  if (kind === 'code') {
    const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
    return { kind, units: codeUnits(decodeText(data), CODE_LANGS[ext] ?? 'text') };
  }
  if (kind === 'pdf') return { kind, ...(await extractPdf(data, opts)) };
  const units = kind === 'pptx' ? await extractPptx(data) : await extractDocx(data);
  return { kind, units };
}
