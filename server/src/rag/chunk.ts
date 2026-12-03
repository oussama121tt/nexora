// RAG.1 — découpage en passages qui respecte la structure : titres, paragraphes, listes et exemples de code ne sont
// coupés qu'en dernier recours. Un passage ne déborde jamais de son unité (page, diapositive, section) : sa
// référence reste exacte. Chevauchement limité : la dernière phrase du passage précédent (≤ OVERLAP caractères).
// La configuration est versionnée (CHUNKER_VERSION) et enregistrée avec chaque document.
import type { Unit } from './extract.js';

export const CHUNK_TARGET = 800;
export const CHUNK_MAX = 1200;
export const OVERLAP = 200;
/** Version de l'extraction (extract.ts) : à incrémenter quand elle change, pour recalculer les passages. */
export const EXTRACTOR_VERSION = 'x2';
/** Configuration enregistrée avec chaque document (extraction + découpage). */
export const CHUNKER_VERSION = `${EXTRACTOR_VERSION}-v2-t${CHUNK_TARGET}-m${CHUNK_MAX}-o${OVERLAP}`;

export interface Passage {
  /** Titre de section le plus proche (contexte), ou null. */
  heading: string | null;
  text: string;
}

/** Ligne qui ressemble à un titre : courte, sans ponctuation finale, numérotée ou majuscule initiale. */
export function isHeading(line: string): boolean {
  const l = line.trim();
  if (l.length < 3 || l.length > 90 || /[.,;:!?]$/.test(l) || /[{}=;()]/.test(l)) return false;
  if (/^(chapitre|partie|section|annexe)\b/i.test(l)) return true;
  if (/^([IVX]+|\d+(\.\d+)*)[.)]?\s+\p{Lu}/u.test(l)) return true;
  const words = l.split(/\s+/);
  return words.length <= 8 && l === l.toUpperCase() && /\p{Lu}{3}/u.test(l);
}

/** Bloc de code : indentation, accolades, points-virgules ou mots-clés en tête de lignes. */
export function isCodeBlock(block: string): boolean {
  const lines = block.split('\n');
  const codey = lines.filter((l) => /^\s{2,}\S|[{};]\s*$|^\s*(def|class|for|while|if|else|return|public|private|int|void|#include|SELECT|CREATE|INSERT|<\w+)/.test(l)).length;
  return lines.length >= 2 && codey / lines.length >= 0.5;
}

/** Découpe un texte trop long par phrases (en gardant les phrases entières). */
function splitLong(text: string, max: number): string[] {
  const sentences = text.match(/[^.!?\n]+(?:[.!?]+|\n|$)/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > max) { out.push(cur.trim()); cur = ''; }
    if (s.length > max) { for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max).trim()); continue; }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

/** Dernière phrase d'un passage, pour le chevauchement (vide si trop longue). */
export function tailSentence(text: string): string {
  const parts = text.trim().split(/(?<=[.!?])\s+/);
  const last = parts[parts.length - 1] ?? '';
  return last.length <= OVERLAP && parts.length > 1 ? last : '';
}

export function chunkUnit(unit: Unit): Passage[] {
  if (unit.quality === 'empty') return [];
  // RAG.3 — code : l'unité est déjà un passage (≤ CODE_UNIT_MAX), sa plage de lignes reste exacte.
  if (unit.ref === 'lines') return [{ heading: unit.title, text: unit.text }];
  // Lignes vides retirées en tête, mais PAS l'indentation de la première ligne (exemples de code).
  const blocks = unit.text.split(/\n{2,}/).map((b) => b.replace(/^(\s*\n)+/, '').trimEnd()).filter((b) => b.trim() !== '');
  // Une page de PDF arrive souvent sans lignes vides : on regroupe alors ligne par ligne autour des titres.
  const units: Array<{ text: string; heading: boolean; code: boolean }> = [];
  for (const b of blocks.length === 1 && blocks[0].length > CHUNK_MAX ? blocks[0].split('\n') : blocks) {
    const firstLine = b.split('\n')[0];
    if (isHeading(firstLine) && b.split('\n').length === 1) units.push({ text: b, heading: true, code: false });
    else units.push({ text: b, heading: false, code: isCodeBlock(b) });
  }
  const out: Passage[] = [];
  let heading: string | null = unit.title;
  let cur = '';
  let prevTail = '';
  const flush = () => {
    const body = cur.replace(/^(\s*\n)+/, '').trimEnd();
    if (!body) return;
    out.push({ heading, text: prevTail && !body.startsWith(prevTail) ? `${prevTail}\n${body}` : body });
    prevTail = tailSentence(body);
    cur = '';
  };
  for (const u of units) {
    if (u.heading) {
      flush();
      prevTail = '';
      heading = u.text;
      continue;
    }
    const limit = u.code ? Math.round(CHUNK_MAX * 1.5) : CHUNK_MAX;
    if (u.text.length > limit) {
      flush();
      for (const piece of u.code ? [u.text.slice(0, limit), ...splitLong(u.text.slice(limit), CHUNK_MAX)] : splitLong(u.text, CHUNK_MAX)) {
        cur = piece;
        flush();
      }
      continue;
    }
    if (cur && (cur.length + u.text.length + 2 > (u.code ? limit : CHUNK_MAX) || cur.length >= CHUNK_TARGET)) flush();
    cur = cur ? `${cur}\n\n${u.text}` : u.text;
  }
  flush();
  // Un titre seul en fin de page n'est pas un passage utile ; un passage minuscule rejoint le précédent.
  return out.filter((p, i) => p.text.length >= 40 || (i === 0 && out.length === 1));
}
