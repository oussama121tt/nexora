// RAG.2 — cours déposés par un enseignant depuis le site : nom de fichier sûr, copie sur disque, indexation, et
// calcul des vecteurs en arrière-plan (bge-m3 sur CPU : ~2,5 passages/s mesurés, donc souvent plus d'une minute).
// Le contenu d'un cours est une DONNÉE : il n'est jamais interprété comme une consigne (voir tutor.ts, neutralize).
import { mkdirSync, writeFileSync, rmSync, existsSync, renameSync } from 'node:fs';
import { dirname, extname, join, resolve, sep } from 'node:path';
import type { Sql } from '../db/pool.js';
import type { Embedder } from './embed.js';
import { embedPending } from './ingest.js';
import { kindOf } from './extract.js';

/** Préfixe des chemins des cours déposés (distinct des chemins relatifs au dossier de rag:ingest). */
export const UPLOAD_PREFIX = 'depot/';

/**
 * Nom de fichier sûr : dernier segment seulement (aucun chemin), forme NFC, caractères limités, extension en
 * minuscules. null si l'extension n'est pas prise en charge (PDF, DOCX, PPTX, fichiers de code) ou si le nom est vide.
 */
export function safeFileName(raw: string): string | null {
  const last = raw.split(/[\\/]/).pop() ?? '';
  const ext = extname(last).toLowerCase();
  if (!kindOf(ext, { code: true })) return null;
  const stem = last.slice(0, last.length - ext.length).normalize('NFC')
    .replace(/[^\p{L}\p{N} ._()-]+/gu, '_').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '').slice(0, 120);
  if (!stem) return null;
  return `${stem}${ext}`;
}

/**
 * Copie le fichier dans un dossier d'attente (<dir>/<code>/.attente/<nom>) ; refuse tout chemin qui sortirait du
 * dossier. La copie définitive (<dir>/<code>/<nom>) n'est remplacée qu'après une indexation réussie (commitUpload) :
 * un nouveau dépôt illisible ne remplace pas l'ancienne version indexée.
 */
export function storeUpload(dir: string, subjectCode: string, name: string, data: Buffer): { staged: string; final: string } {
  const root = resolve(dir);
  const folder = resolve(root, subjectCode.replace(/[^a-z0-9-]/gi, '_'));
  const final = resolve(folder, name);
  const staged = resolve(folder, '.attente', name);
  if (!final.startsWith(folder + sep) || !staged.startsWith(folder + sep)) throw new Error('chemin de fichier refusé');
  mkdirSync(dirname(staged), { recursive: true });
  writeFileSync(staged, data);
  return { staged, final };
}

export function commitUpload(files: { staged: string; final: string }): void {
  renameSync(files.staged, files.final);
}

export function removeStored(path: string | null, dir: string): void {
  if (!path) return;
  const root = resolve(dir);
  const target = resolve(path);
  if (target.startsWith(root + sep) && existsSync(target)) rmSync(target);
}

export const uploadDirDefault = (serverRoot: string) => join(serverRoot, 'data', 'cours-deposes');

/** File des calculs de vecteurs, une matière à la fois ; l'état réel se lit toujours en base (passages sans vecteur). */
export class EmbedQueue {
  private readonly waiting = new Set<string>();
  private running: string | null = null;
  lastError: Map<string, string> = new Map();

  constructor(private readonly sql: Sql, private readonly embedder: Embedder | null, private readonly log?: (m: string, x?: Record<string, unknown>) => void) {}

  get model(): string | null {
    return this.embedder?.model ?? null;
  }

  isBusy(subjectId: string): boolean {
    return this.running === subjectId || this.waiting.has(subjectId);
  }

  schedule(subjectId: string): void {
    if (!this.embedder) return;
    this.waiting.add(subjectId);
    void this.drain();
  }

  async idle(): Promise<void> {
    while (this.running || this.waiting.size) await new Promise((r) => setTimeout(r, 10));
  }

  private async drain(): Promise<void> {
    if (this.running || !this.embedder) return;
    for (const subjectId of this.waiting) {
      this.waiting.delete(subjectId);
      this.running = subjectId;
      try {
        const r = await embedPending(this.sql, subjectId, this.embedder);
        this.lastError.delete(subjectId);
        this.log?.('vecteurs des cours déposés', { subjectId, embedded: r.embedded, pending: r.pending });
      } catch (e) {
        // Ollama arrêté, modèle absent… : les passages restent cherchables par mots ; on réessaiera au prochain dépôt.
        this.lastError.set(subjectId, (e as Error).message.slice(0, 200));
      } finally {
        this.running = null;
      }
    }
    if (this.waiting.size) void this.drain();
  }
}
