// RAG.2 — textes de la page « Cours » de l'enseignant (fonctions pures, testées).
import type { CourseDocument, UploadReport } from './api.js';

export const STATUS_TEXT: Record<CourseDocument['status'], string> = {
  indexed: 'Indexé', partial: 'Indexé en partie', ignored: 'Ignoré (aucun texte)',
};

const list = (refs: string[], max = 8) => (refs.length > max ? `${refs.slice(0, max).join(', ')}… (${refs.length})` : refs.join(', '));

/** Résumé d'un dépôt, montré juste après l'envoi. */
export function uploadSummary(r: UploadReport, embedding: boolean): string[] {
  const lines: string[] = [];
  if (r.action === 'unchanged') lines.push('Fichier identique à la version déjà indexée : rien n’a été recalculé.');
  else if (r.status !== 'ignored') {
    const code = /\.(py|sql|java|c|h|php|js|html|css)$/i.test(r.path);
    const what = code ? `${r.units > 1 ? 'blocs' : 'bloc'} de code (référence : lignes)` : `${r.units > 1 ? 'unités' : 'unité'} (pages, diapositives ou sections)`;
    lines.push(`${r.action === 'updated' ? 'Nouvelle version indexée' : 'Cours indexé'} : ${r.chunks} passage${r.chunks > 1 ? 's' : ''} sur ${r.units} ${what}.`);
  }
  if (r.status === 'ignored') lines.push(`Aucun passage utilisable : ${r.reason ?? 'pas de texte'}. La tutrice ne pourra pas citer ce document.`);
  const kept = (r.ocr ?? []).filter((o) => o.kept);
  if (kept.length) lines.push(`Lu par OCR (à relire) : ${list(kept.map((o) => `${o.label} (confiance ${o.confidence})`))}.`);
  if (r.empty.length) lines.push(r.ocr ? `Sans texte utilisable, même après OCR : ${list(r.empty)}.` : `Sans texte (scan ou image, OCR désactivée) : ${list(r.empty)}.`);
  if (r.garbled.length) lines.push(`Texte mal extrait (ignoré) : ${list(r.garbled)}.`);
  if (embedding && r.chunks > 0 && r.action !== 'unchanged') lines.push('Recherche par le sens en préparation (calcul des vecteurs) : en attendant, la tutrice trouve ce cours par les mots.');
  return lines;
}

/** Ligne d'état d'un document dans la liste. */
export function documentMeta(d: CourseDocument): string {
  const parts = [d.kind.toUpperCase(), `${d.chunks} passage${d.chunks > 1 ? 's' : ''}`];
  if (d.emptyUnits.length) parts.push(`${d.emptyUnits.length} sans texte`);
  if (d.garbledUnits.length) parts.push(`${d.garbledUnits.length} mal extraite${d.garbledUnits.length > 1 ? 's' : ''}`);
  if (d.ocrUnits?.length) parts.push(`${d.ocrUnits.length} page${d.ocrUnits.length > 1 ? 's' : ''} lue${d.ocrUnits.length > 1 ? 's' : ''} par OCR`);
  if (d.pendingEmbeddings) parts.push(`${d.pendingEmbeddings} vecteur${d.pendingEmbeddings > 1 ? 's' : ''} en attente`);
  parts.push(d.origin === 'upload' ? `déposé${d.uploader ? ` par ${d.uploader}` : ''}` : 'dossier de cours (rag:ingest)');
  return parts.join(' · ');
}

export const formatSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(b / 1024))} Ko`);
