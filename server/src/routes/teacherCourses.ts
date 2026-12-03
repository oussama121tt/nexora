// RAG.2 — cours d'une matière, côté enseignant (/prof/cours) : liste des documents indexés (dossier et dépôts),
// dépôt d'un PDF, DOCX ou PPTX depuis le site, suppression d'un dépôt. Voir docs/RAG.md, « Cours déposés ».
// Un enseignant ne gère que les matières actives où il est inscrit (admin : toutes) ; hors périmètre : 404.
//   GET    /api/teacher/courses?subject=       documents, état de l'indexation et des vecteurs
//   POST   /api/teacher/courses?subject=       multipart, un fichier → rapport d'indexation (201)
//   DELETE /api/teacher/courses/:id            dépôt seulement (un document du dossier est géré par rag:ingest)
import type { FastifyPluginAsync } from 'fastify';
import multipart from '@fastify/multipart';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import { TEACHER_PLUS } from '../auth/roles.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { managesSubject } from './teacherExercises.js';
import { ingestOneFile } from '../rag/ingest.js';
import type { OcrEngine } from '../rag/ocr.js';
import { EmbedQueue, UPLOAD_PREFIX, commitUpload, removeStored, safeFileName, storeUpload } from '../rag/uploads.js';

const uuid = z.string().uuid();
const notFound = (what: string) => ({ error: `${what} introuvable`, code: 'NOT_FOUND' });

export function teacherCourseRoutes(deps: { session: SessionDeps; sql: Sql; uploadDir: string; maxMb: number; embeds: EmbedQueue; ocr?: OcrEngine }): FastifyPluginAsync {
  const { session, sql } = deps;
  return async (fastify) => {
    mapDbErrors(fastify);
    // Enregistré ici seulement : les autres routes du serveur ne reçoivent pas de fichiers.
    await fastify.register(multipart, { limits: { fileSize: deps.maxMb * 1024 * 1024, files: 1, fields: 5 } });
    const staff = (req: Parameters<typeof requireUser>[1], rep: Parameters<typeof requireUser>[2]) => requireUser(session, req, rep, TEACHER_PLUS);

    fastify.get('/teacher/courses', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject requis', code: 'VALIDATION_ERROR' });
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send(notFound('matière'));
      const docs = await sql<Array<{
        id: string; title: string; source_path: string; kind: string; origin: string; status: string; ignore_reason: string | null;
        units_total: number; units_empty: number; units_garbled: number; issues: Array<{ ref: string; quality: string }>;
        size_bytes: string; updated_at: Date; uploader: string | null; chunks: number; pending: number; ocr_units: Array<{ ref: string; confidence: number }>;
      }>>`
        select d.id, d.title, d.source_path, d.kind, d.origin, d.status, d.ignore_reason, d.units_total, d.units_empty,
               d.units_garbled, d.issues, d.size_bytes::text, d.updated_at, u.name as uploader, d.ocr_units,
               (select count(*)::int from rag_chunks c where c.document_id = d.id) as chunks,
               (select count(*)::int from rag_chunks c where c.document_id = d.id and c.embedding is null) as pending
        from rag_documents d left join "user" u on u.id = d.uploaded_by
        where d.subject_id = ${q.data.subject} and d.owner_user_id is null -- documents privés des étudiants : jamais montrés
        order by d.origin desc, d.updated_at desc, d.title`;
      // Vecteurs en attente (Ollama absent ou lent au dépôt) : nouvel essai à l'ouverture de la page, un seul à la fois.
      if (deps.embeds.model && !deps.embeds.isBusy(q.data.subject) && docs.some((d) => d.pending > 0)) deps.embeds.schedule(q.data.subject);
      return {
        embedModel: deps.embeds.model,
        embedding: deps.embeds.isBusy(q.data.subject),
        embedError: deps.embeds.lastError.get(q.data.subject) ?? null,
        documents: docs.map((d) => ({
          id: d.id, title: d.title, path: d.source_path, kind: d.kind, origin: d.origin, status: d.status, reason: d.ignore_reason,
          units: d.units_total, emptyUnits: d.issues.filter((i) => i.quality === 'empty').map((i) => i.ref),
          garbledUnits: d.issues.filter((i) => i.quality === 'garbled').map((i) => i.ref),
          sizeBytes: Number(d.size_bytes), updatedAt: d.updated_at, uploader: d.uploader, chunks: d.chunks, pendingEmbeddings: d.pending,
          ocrUnits: d.ocr_units,
        })),
      };
    });

    fastify.post('/teacher/courses', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject requis', code: 'VALIDATION_ERROR' });
      if (!(await managesSubject(sql, user, q.data.subject))) return reply.status(404).send(notFound('matière'));
      if (!request.isMultipart()) return reply.status(415).send({ error: 'envoyez le fichier en multipart/form-data', code: 'UNSUPPORTED_MEDIA_TYPE' });
      const part = await request.file();
      if (!part) return reply.status(400).send({ error: 'aucun fichier reçu', code: 'VALIDATION_ERROR' });
      const name = safeFileName(part.filename ?? '');
      if (!name) {
        part.file.resume();
        return reply.status(400).send({ error: 'format non pris en charge : PDF, DOCX, PPTX ou fichier de code (.py, .sql, .java, .c, .h, .php, .js, .html, .css)', code: 'UNSUPPORTED_FORMAT' });
      }
      let data: Buffer;
      try {
        data = await part.toBuffer();
      } catch {
        return reply.status(413).send({ error: `fichier trop volumineux (${deps.maxMb} Mo au plus)`, code: 'FILE_TOO_LARGE' });
      }
      if (!data.length) return reply.status(400).send({ error: 'fichier vide', code: 'VALIDATION_ERROR' });
      const [subject] = await sql<{ code: string }[]>`select code from subjects where id = ${q.data.subject}`;
      const rel = `${UPLOAD_PREFIX}${name}`;
      // Un document du dossier de cours au même chemin n'est pas remplacé par un dépôt (chemins distincts : depot/…).
      const files = storeUpload(deps.uploadDir, subject.code, name, data);
      const report = await ingestOneFile(sql, { subjectId: q.data.subject, rel, file: files.staged, from: { origin: 'upload', uploadedBy: user.id, storedPath: files.final }, ocr: deps.ocr });
      if (report.status === 'error' || report.status === 'unsupported') {
        // Rien d'indexé : la copie en attente est supprimée ; une version précédente reste indexée et conservée.
        removeStored(files.staged, deps.uploadDir);
        return reply.status(422).send({ error: report.reason ?? 'fichier illisible', code: 'EXTRACTION_FAILED', report });
      }
      commitUpload(files);
      if (report.chunks > 0) deps.embeds.schedule(q.data.subject);
      request.log.info({ subject: q.data.subject, path: rel, action: report.action, status: report.status, chunks: report.chunks }, 'cours déposé');
      return reply.status(report.action === 'unchanged' ? 200 : 201).send({ report, embedding: deps.embeds.model !== null && report.chunks > 0 });
    });

    fastify.delete('/teacher/courses/:id', async (request, reply) => {
      const user = await staff(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const [d] = await sql<Array<{ subject_id: string; origin: string; stored_path: string | null }>>`
        select subject_id, origin, stored_path from rag_documents where id = ${id.data} and owner_user_id is null`;
      if (!d || !(await managesSubject(sql, user, d.subject_id))) return reply.status(404).send(notFound('document'));
      if (d.origin !== 'upload') return reply.status(409).send({ error: 'document du dossier de cours : retirez le fichier du dossier puis relancez npm run rag:ingest', code: 'FOLDER_DOCUMENT' });
      // Passages supprimés avec le document (on delete cascade) : la tutrice ne peut plus les citer.
      await sql`delete from rag_documents where id = ${id.data}`;
      removeStored(d.stored_path, deps.uploadDir);
      return { id: id.data, deleted: true };
    });
  };
}
