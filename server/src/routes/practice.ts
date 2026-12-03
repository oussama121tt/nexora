// ENTRAÎNEMENT — l'étudiant dépose ses propres cours (privés) et passe des tests d'entraînement générés à partir
// de ces cours (docs/ENTRAINEMENT.md). Réservé au rôle étudiant ; chaque ressource est vérifiée côté serveur
// (propriétaire du document ou du test, inscription à la matière).
//   GET    /api/practice/config
//   GET    /api/practice/documents                POST /api/practice/documents?subject=<id> (multipart)
//   DELETE /api/practice/documents/:id          GET  /api/practice/course-documents (cours de ses matières)
//   GET    /api/practice/tests                    POST /api/practice/tests
//   GET    /api/practice/tests/:id                POST /api/practice/tests/:id/submit
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import multipart from '@fastify/multipart';
import { z } from 'zod';
import { requireUser, type SessionDeps } from '../auth/session.js';
import type { Sql } from '../db/pool.js';
import { mapDbErrors } from './dbErrors.js';
import { isUniqueViolation } from '../subjects/repo.js';
import { ingestOneFile } from '../rag/ingest.js';
import type { OcrEngine } from '../rag/ocr.js';
import { EmbedQueue, commitUpload, removeStored, safeFileName, storeUpload } from '../rag/uploads.js';
import { qcmView, studentAnswerSchema, type StudentAnswer } from '../learning/grading.js';
import type { CodeExecutor } from '../learning/codeRunner.js';
import type { PracticeJobs } from '../practice/jobs.js';
import { understandDocument } from '../practice/understand.js';
import { correctAnswerText, givenText, gradeQuestion, nextTestSuggestion, type PracticeQuestionRow } from '../practice/grade.js';

const uuid = z.string().uuid();
/** Au plus 30 documents privés par étudiant (dépôts de démonstration, disque du serveur). */
export const MAX_STUDENT_DOCUMENTS = 30;
const testBody = z.object({
  document_id: uuid,
  kind: z.enum(['qcm', 'exercices']),
  count: z.number().int().min(1).max(10),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  previous_test_id: uuid.optional(),
}).strict();
const submitBody = z.object({ answers: z.array(z.object({ question_id: uuid, answer: studentAnswerSchema })).max(10) }).strict();

interface TestRow {
  id: string; user_id: string; document_id: string | null; document_title: string; subject_id: string | null; kind: 'qcm' | 'exercices';
  question_type: 'qcm' | 'completer' | 'code' | null; count: number; difficulty: 1 | 2 | 3; status: 'generating' | 'ready' | 'failed' | 'submitted';
  error: string | null; previous_test_id: string | null; focus: string[]; generation: Record<string, unknown>; score: number | null; created_at: Date; submitted_at: Date | null;
}

export function practiceRoutes(deps: {
  session: SessionDeps; sql: Sql; uploadDir: string; maxMb: number; embeds: EmbedQueue; ocr?: OcrEngine;
  jobs: PracticeJobs | null; jobsReason: string | null; runner: CodeExecutor | null;
}): FastifyPluginAsync {
  const { session, sql } = deps;
  const student = async (req: FastifyRequest, rep: FastifyReply) => {
    const user = await requireUser(session, req, rep, ['student']);
    if (user) await session.linkAccount?.(user.id);
    return user;
  };
  const notFound = (what: string) => ({ error: `${what} introuvable`, code: 'NOT_FOUND' });

  return async (fastify) => {
    mapDbErrors(fastify);
    await fastify.register(multipart, { limits: { fileSize: deps.maxMb * 1024 * 1024, files: 1, fields: 5 } });

    fastify.get('/practice/config', async (request, reply) => {
      if (!(await student(request, reply))) return reply;
      return { available: Boolean(deps.jobs), reason: deps.jobsReason, model: deps.jobs?.model ?? null, codeExercises: Boolean(deps.runner), waiting: deps.jobs?.waiting ?? 0, maxMb: deps.maxMb };
    });

    // ---------- Documents privés ----------
    fastify.get('/practice/documents', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      const rows = await sql<Array<{ id: string; title: string; kind: string; status: string; subject_id: string; subject_name: string; units_total: number; issues: Array<{ ref: string; quality: string }>; ocr_units: Array<{ ref: string; confidence: number }>; chunks: number; pending: number; updated_at: Date; size_bytes: string }>>`
        select d.id, d.title, d.kind, d.status, d.subject_id, s.name as subject_name, d.units_total, d.issues, d.ocr_units, d.updated_at, d.size_bytes::text,
               (select count(*)::int from rag_chunks c where c.document_id = d.id) as chunks,
               (select count(*)::int from rag_chunks c where c.document_id = d.id and c.embedding is null) as pending
        from rag_documents d join subjects s on s.id = d.subject_id
        where d.owner_user_id = ${user.id} order by d.updated_at desc`;
      return rows.map((d) => ({
        id: d.id, title: d.title, kind: d.kind, status: d.status, subject: { id: d.subject_id, name: d.subject_name }, units: d.units_total,
        emptyUnits: d.issues.filter((i) => i.quality === 'empty').map((i) => i.ref), ocrUnits: d.ocr_units, chunks: d.chunks,
        pendingEmbeddings: d.pending, updatedAt: d.updated_at, sizeBytes: Number(d.size_bytes),
      }));
    });

    // Cours des matières de l'étudiant (déposés par l'enseignant ou indexés depuis le dossier de cours) : un test peut
    // aussi être tiré de ces documents. Lecture seule ; aucun document privé d'un autre étudiant.
    fastify.get('/practice/course-documents', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      const rows = await sql<Array<{ id: string; title: string; kind: string; subject_id: string; subject_name: string; chunks: number }>>`
        select d.id, d.title, d.kind, d.subject_id, s.name as subject_name,
               (select count(*)::int from rag_chunks c where c.document_id = d.id) as chunks
        from rag_documents d
        join subjects s on s.id = d.subject_id and s.archived_at is null
        join enrollments e on e.subject_id = d.subject_id and e.user_id = ${user.id}
        where d.owner_user_id is null and d.status <> 'ignored'
        order by s.name, d.title`;
      return rows.filter((d) => d.chunks > 0).map((d) => ({ id: d.id, title: d.title, kind: d.kind, subject: { id: d.subject_id, name: d.subject_name }, chunks: d.chunks }));
    });

    fastify.post('/practice/documents', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      const q = z.object({ subject: uuid }).safeParse(request.query);
      if (!q.success) return reply.status(400).send({ error: 'paramètre subject requis', code: 'VALIDATION_ERROR' });
      // Seulement dans une matière où l'étudiant est inscrit (sinon « introuvable », rien n'est révélé).
      const [subject] = await sql<{ code: string }[]>`
        select s.code from subjects s join enrollments e on e.subject_id = s.id and e.user_id = ${user.id}
        where s.id = ${q.data.subject} and s.archived_at is null`;
      if (!subject) return reply.status(404).send(notFound('matière'));
      const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from rag_documents where owner_user_id = ${user.id}`;
      if (!request.isMultipart()) return reply.status(415).send({ error: 'envoyez le fichier en multipart/form-data', code: 'UNSUPPORTED_MEDIA_TYPE' });
      const part = await request.file();
      if (!part) return reply.status(400).send({ error: 'aucun fichier reçu', code: 'VALIDATION_ERROR' });
      const name = safeFileName(part.filename ?? '');
      if (!name) { part.file.resume(); return reply.status(400).send({ error: 'format non pris en charge : PDF, DOCX, PPTX ou fichier de code', code: 'UNSUPPORTED_FORMAT' }); }
      let data: Buffer;
      try { data = await part.toBuffer(); } catch { return reply.status(413).send({ error: `fichier trop volumineux (${deps.maxMb} Mo au plus)`, code: 'FILE_TOO_LARGE' }); }
      if (!data.length) return reply.status(400).send({ error: 'fichier vide', code: 'VALIDATION_ERROR' });
      const rel = `etudiant/${user.id}/${name}`;
      const [existing] = await sql`select 1 from rag_documents where subject_id = ${q.data.subject} and source_path = ${rel}`;
      if (!existing && n >= MAX_STUDENT_DOCUMENTS) return reply.status(409).send({ error: `${MAX_STUDENT_DOCUMENTS} documents au plus : supprimez-en un d’abord`, code: 'TOO_MANY_DOCUMENTS' });
      const files = storeUpload(deps.uploadDir, `${subject.code}-etudiants-${user.id}`, name, data);
      const report = await ingestOneFile(sql, { subjectId: q.data.subject, rel, file: files.staged, ocr: deps.ocr,
        from: { origin: 'student', uploadedBy: user.id, storedPath: files.final, ownerUserId: user.id } });
      if (report.status === 'error' || report.status === 'unsupported') {
        removeStored(files.staged, deps.uploadDir);
        return reply.status(422).send({ error: report.reason ?? 'fichier illisible', code: 'EXTRACTION_FAILED', report });
      }
      commitUpload(files);
      if (report.chunks > 0) deps.embeds.schedule(q.data.subject);
      return reply.status(report.action === 'unchanged' ? 200 : 201).send({ report, embedding: deps.embeds.model !== null && report.chunks > 0 });
    });

    fastify.delete('/practice/documents/:id', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const [d] = await sql<{ stored_path: string | null }[]>`select stored_path from rag_documents where id = ${id.data} and owner_user_id = ${user.id}`;
      if (!d) return reply.status(404).send(notFound('document'));
      // Les tests déjà passés restent (titre gardé) ; leurs questions gardent le passage cité.
      await sql`delete from rag_documents where id = ${id.data}`;
      removeStored(d.stored_path, deps.uploadDir);
      return { id: id.data, deleted: true };
    });

    // ---------- Tests d'entraînement ----------
    fastify.get('/practice/tests', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      const rows = await sql<TestRow[]>`select * from practice_tests where user_id = ${user.id} order by created_at desc limit 50`;
      return rows.map((t) => ({
        id: t.id, documentId: t.document_id, documentTitle: t.document_title, kind: t.kind, questionType: t.question_type, count: t.count,
        difficulty: t.difficulty, status: t.status, error: t.error, score: t.score, questions: (t.generation.accepted as number | undefined) ?? null,
        createdAt: t.created_at, submittedAt: t.submitted_at,
      }));
    });

    fastify.post('/practice/tests', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      if (!deps.jobs) return reply.status(503).send({ error: deps.jobsReason ?? 'génération indisponible', code: 'GENERATION_UNAVAILABLE' });
      const b = testBody.safeParse(request.body);
      if (!b.success) return reply.status(400).send({ error: `${b.error.issues[0].path.join('.')} : ${b.error.issues[0].message}`, code: 'VALIDATION_ERROR' });
      const [busy] = await sql`select 1 from practice_tests where user_id = ${user.id} and status = 'generating'`;
      if (busy) return reply.status(409).send({ error: 'un test est déjà en préparation : attendez qu’il soit prêt', code: 'ALREADY_GENERATING' });
      // Agent de compréhension : document privé de l'étudiant, langage, passages utilisables.
      const u = await understandDocument(sql, b.data.document_id, user.id);
      if (!u) return reply.status(404).send(notFound('document'));
      if (!u.passages.length) return reply.status(422).send({ error: 'ce document n’a pas de passage assez long pour en tirer une question', code: 'NO_USABLE_PASSAGE' });
      const questionType = b.data.kind === 'qcm' ? 'qcm' : (u.python && deps.runner ? 'code' : 'completer');
      // Agent de personnalisation : un test « suivant » reprend d'abord les passages des questions ratées.
      let focus: string[] = [];
      if (b.data.previous_test_id) {
        const [prev] = await sql<{ id: string }[]>`select id from practice_tests where id = ${b.data.previous_test_id} and user_id = ${user.id} and status = 'submitted' and document_id = ${b.data.document_id}`;
        if (!prev) return reply.status(404).send(notFound('test précédent'));
        focus = (await sql<{ source_chunk_id: string }[]>`
          select source_chunk_id::text from practice_questions where test_id = ${prev.id} and correct is not true and source_chunk_id is not null order by position`).map((r) => r.source_chunk_id);
      }
      let t: { id: string };
      try {
        [t] = await sql<{ id: string }[]>`
        insert into practice_tests (user_id, document_id, document_title, subject_id, kind, question_type, count, difficulty, previous_test_id, focus, generation)
        values (${user.id}, ${u.documentId}, ${u.title}, ${u.subjectId}, ${b.data.kind}, ${questionType}, ${b.data.count}, ${b.data.difficulty},
                ${b.data.previous_test_id ?? null}, ${sql.json(focus)}, ${sql.json({ python: u.python, competencies: u.competencies } as never)})
        returning id`;
      } catch (err) {
        // Deux demandes simultanées : l'index « un seul test en préparation » refuse la seconde.
        if (isUniqueViolation(err)) return reply.status(409).send({ error: 'un test est déjà en préparation : attendez qu’il soit prêt', code: 'ALREADY_GENERATING' });
        throw err;
      }
      deps.jobs.start({ testId: t.id, userId: user.id, documentId: u.documentId, questionType, count: b.data.count, difficulty: b.data.difficulty, focus });
      return reply.status(202).send({ id: t.id, status: 'generating', questionType, python: u.python, competencies: u.competencies, focus: focus.length, waiting: deps.jobs.waiting });
    });

    const testOf = async (userId: string, id: string) => {
      const [t] = await sql<TestRow[]>`select * from practice_tests where id = ${id} and user_id = ${userId}`;
      return t ?? null;
    };
    const questionsOf = (testId: string) => sql<PracticeQuestionRow[]>`select * from practice_questions where test_id = ${testId} order by position`;

    fastify.get('/practice/tests/:id', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      if (!id.success) return reply.status(400).send({ error: 'identifiant invalide', code: 'VALIDATION_ERROR' });
      const t = await testOf(user.id, id.data);
      if (!t) return reply.status(404).send(notFound('test'));
      const base = {
        id: t.id, documentId: t.document_id, documentTitle: t.document_title, kind: t.kind, questionType: t.question_type, count: t.count, difficulty: t.difficulty,
        status: t.status, error: t.error, score: t.score, createdAt: t.created_at, submittedAt: t.submitted_at,
        generation: { model: t.generation.model ?? null, accepted: t.generation.accepted ?? null, asked: t.generation.asked ?? t.count, rejected: Array.isArray(t.generation.rejected) ? t.generation.rejected.length : 0, competencies: t.generation.competencies ?? [], python: t.generation.python ?? null, ms: t.generation.ms ?? null },
        // Raisons des questions écartées (transparence : ce que le serveur a refusé et pourquoi).
        rejected: Array.isArray(t.generation.rejected) ? (t.generation.rejected as Array<{ ref: string; reasons: string[] }>).map((r) => ({ ref: r.ref, reasons: r.reasons.map((x) => x.slice(0, 300)) })) : [],
        focus: t.focus.length, previousTestId: t.previous_test_id,
      };
      if (t.status === 'generating' || t.status === 'failed') return { ...base, questions: [] };
      const qs = await questionsOf(t.id);
      if (t.status === 'ready') {
        // Avant la copie : ni bonne réponse, ni explication, ni solution de référence.
        return { ...base, questions: qs.map((q) => ({
          id: q.id, position: q.position, type: q.type, statement: q.statement,
          choices: q.type === 'qcm' ? qcmView(q.content, `${user.id}:${q.id}`, q.id) : null,
          code: q.type === 'code' ? q.content.code ?? null : null, hints: q.type === 'code' ? q.content.hints ?? [] : [],
          sourceRef: q.source_ref,
        })) };
      }
      const wrong = qs.filter((q) => !q.correct).map((q) => q.source_chunk_id).filter((x): x is string => Boolean(x));
      return { ...base,
        suggestion: t.document_id ? nextTestSuggestion(t.score ?? 0, qs.length, t.difficulty, wrong) : null,
        questions: qs.map((q) => ({
          id: q.id, position: q.position, type: q.type, statement: q.statement,
          choices: q.type === 'qcm' ? qcmView(q.content, `${user.id}:${q.id}`, q.id) : null,
          code: q.type === 'code' ? q.content.code ?? null : null,
          given: givenText(q), correct: Boolean(q.correct), expected: correctAnswerText(q), explanation: q.explanation,
          feedback: q.feedback, sourceRef: q.source_ref, sourceExcerpt: q.source_excerpt,
        })) };
    });

    fastify.post('/practice/tests/:id/submit', async (request, reply) => {
      const user = await student(request, reply);
      if (!user) return reply;
      const id = uuid.safeParse((request.params as { id: string }).id);
      const b = submitBody.safeParse(request.body);
      if (!id.success || !b.success) return reply.status(400).send({ error: 'copie invalide', code: 'VALIDATION_ERROR' });
      const t = await testOf(user.id, id.data);
      if (!t) return reply.status(404).send(notFound('test'));
      if (t.status === 'submitted') return reply.status(409).send({ error: 'copie déjà rendue : lancez un nouveau test', code: 'ALREADY_SUBMITTED' });
      if (t.status !== 'ready') return reply.status(409).send({ error: 'test pas encore prêt', code: 'NOT_READY' });
      const qs = await questionsOf(t.id);
      const given = new Map<string, StudentAnswer>(b.data.answers.map((a) => [a.question_id, a.answer]));
      if ([...given.keys()].some((k) => !qs.some((q) => q.id === k))) return reply.status(400).send({ error: 'réponse à une question d’un autre test', code: 'VALIDATION_ERROR' });
      let graded;
      try {
        graded = await Promise.all(qs.map((q) => gradeQuestion(q, given.get(q.id) ?? null, deps.runner)));
      } catch (e) {
        // Exécuteur en panne : rien n'est enregistré, l'étudiant peut renvoyer (ce n'est pas son erreur).
        return reply.status(503).send({ error: (e as Error).message, code: 'RUNNER_UNAVAILABLE' });
      }
      const score = graded.filter((g) => g.correct).length;
      const ok = await sql.begin(async (tx) => {
        const [locked] = await tx<{ status: string }[]>`select status from practice_tests where id = ${t.id} for update`;
        if (locked.status !== 'ready') return false;
        for (const g of graded) {
          await tx`update practice_questions set student_answer = ${g.stored ? tx.json(g.stored as never) : null}, correct = ${g.correct},
                     feedback = ${g.feedback ? tx.json(g.feedback as never) : null} where id = ${g.questionId}`;
        }
        await tx`update practice_tests set status = 'submitted', score = ${score}, submitted_at = now() where id = ${t.id}`;
        return true;
      });
      if (!ok) return reply.status(409).send({ error: 'copie déjà rendue : lancez un nouveau test', code: 'ALREADY_SUBMITTED' });
      return { id: t.id, score, total: qs.length };
    });
  };
}
