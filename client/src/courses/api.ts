// RAG.2 — cours d'une matière côté enseignant : liste, dépôt d'un fichier, suppression d'un dépôt.
import { AccountApiError, request } from '../auth/accountApi.js';

export interface CourseDocument {
  id: string; title: string; path: string; kind: 'pdf' | 'docx' | 'pptx' | 'code'; origin: 'folder' | 'upload';
  status: 'indexed' | 'partial' | 'ignored'; reason: string | null; units: number; emptyUnits: string[]; garbledUnits: string[];
  sizeBytes: number; updatedAt: string; uploader: string | null; chunks: number; pendingEmbeddings: number;
  /** RAG.3 — pages lues par OCR, avec la confiance de Tesseract (0–100). */
  ocrUnits?: Array<{ ref: string; confidence: number }>;
}
export interface CourseList { embedModel: string | null; embedding: boolean; embedError: string | null; documents: CourseDocument[] }
export interface UploadReport {
  path: string; action: 'new' | 'updated' | 'unchanged' | 'skipped'; status: 'indexed' | 'partial' | 'ignored' | 'unsupported' | 'error';
  reason: string | null; units: number; empty: string[]; garbled: string[]; chunks: number;
  /** RAG.3 — pages soumises à l'OCR. */
  ocr?: Array<{ label: string; confidence: number | null; kept: boolean; reason?: string }>;
}

export const coursesApi = {
  list: (subjectId: string) => request<CourseList>('GET', `/api/teacher/courses?subject=${encodeURIComponent(subjectId)}`),
  remove: (id: string) => request<{ id: string }>('DELETE', `/api/teacher/courses/${encodeURIComponent(id)}`),
  /** Dépôt d'un fichier (multipart). Les erreurs du serveur (format, taille, fichier illisible) remontent telles quelles. */
  async upload(subjectId: string, file: File): Promise<{ report: UploadReport; embedding: boolean }> {
    const form = new FormData();
    form.append('file', file, file.name);
    let res: Response;
    try {
      res = await fetch(`/api/teacher/courses?subject=${encodeURIComponent(subjectId)}`, { method: 'POST', body: form });
    } catch {
      throw new AccountApiError(0, undefined, 'Connexion impossible. Vérifiez le réseau.');
    }
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string; report?: UploadReport; embedding?: boolean };
    if (!res.ok) throw new AccountApiError(res.status, body.code, body.error ?? `Dépôt refusé (erreur ${res.status}).`);
    return body as { report: UploadReport; embedding: boolean };
  },
};
