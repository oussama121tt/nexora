import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getLLMProvider } from '../providers/llm/index.js';
import { config } from '../config.js';
import { ktCatalogue, ktClient, ktHistoryStore } from '../kt/runtime.js';
import { ensureKtProfile } from '../kt/ensureProfile.js';
import { withKtProfile } from '../kt/store.js';
import { allowAnonymous, sessionDeps } from '../kt/runtime.js';
import { identityOf } from '../auth/session.js';
import { db } from '../kt/runtime.js';
import { ragSearch } from '../rag/runtime.js';
import { ABSTAIN_MESSAGE, CitationFilter, CitedAnswerGate, RAG_TEMPERATURE, citationFewShot, isContentQuestion, ragInstructions, sourceCards, type SourceCard } from '../rag/tutor.js';
import { subjectsOfUser } from '../subjects/repo.js';
import { activeQuizzes, quizDecision, quizInstructions, type ActiveQuiz, type QuizDecision } from '../agents/pedagogique.js';
import { studentIdFor } from '../learning/repo.js';
import { neutralize } from '../rag/tutor.js';
import { challengeChatContext, challengeInstructions, type ChallengeChatContext } from '../challenges/tutor.js';
import { practiceChatContext, practiceInstructions, type PracticeChatContext } from '../practice/tutor.js';
import { StageTimer } from '../perf/timing.js';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const chatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string()
      .max(4000, 'Message exceeds maximum length of 4000 characters')
      .refine((val) => val.trim().length > 0, {
        message: 'Message content cannot be empty or whitespace only'
      })
  })).max(40, 'Exceeded maximum history limit of 40 messages'),
  systemPrompt: z.string().max(4000).optional(),
  // DEFI.1 — discussion d'un défi : le serveur charge lui-même l'énoncé et le code (jamais le client).
  challenge_id: z.string().uuid().optional(),
  // ENTRAÎNEMENT — question corrigée d'un test d'entraînement : le serveur charge le contexte (propriétaire seulement).
  practice_question_id: z.string().uuid().optional()
});

export const chatRoutes: FastifyPluginAsync = async (fastify) => {
  const systemPromptPath = join(__dirname, '../../prompts/system.fr.md');
  let defaultSystemPrompt = 'Tu es un assistant utile et bienveillant.';
  
  try {
    defaultSystemPrompt = readFileSync(systemPromptPath, 'utf-8');
  } catch {
    console.warn('System prompt file not found, using default');
  }

  fastify.post('/chat', async (request, reply) => {
    const parseResult = chatSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: 'Invalid request body',
        code: 'VALIDATION_ERROR',
        issues: parseResult.error.issues.map((issue) => ({
          path: issue.path,
          message: issue.message
        }))
      });
    }

    const { messages, challenge_id: challengeId, practice_question_id: practiceId } = parseResult.data;
    // PERF.2 — durée de chaque étape (journal « chat sse » et en-tête Server-Timing).
    const timer = new StageTimer();

    const llmProvider = getLLMProvider();
    // A2: Toujours le prompt tuteur du serveur, systemPrompt client ignoré
    // NEXORA-KT — profil de maîtrise ajouté seulement si la session a des réponses KT (sinon inchangé).
    // AUTH.1 — identité : connecté → son étudiant ; sinon démo si autorisée ; sinon 401.
    const who = await timer.time('identity', () => identityOf(sessionDeps, request));
    if (!who.ok && !allowAnonymous) return reply.status(401).send({ error: 'connexion requise', code: 'UNAUTHENTICATED' });
    const kid = who.ok ? who.key : undefined;
    const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const viewerId = who.ok ? who.userId : undefined;
    const useRag = Boolean(ragSearch && db && viewerId && lastUser);

    // PERF.2 — en-têtes du flux envoyés TOUT DE SUITE (après l'identité) : le client reçoit un signe de vie et l'état
    // « je cherche dans tes cours… » pendant la recherche, même au premier démarrage (chargements plus longs). Toute
    // erreur après ce point est envoyée en événement SSE « error » (le code HTTP est déjà parti).
    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.setHeader('Server-Timing', timer.header());
    reply.raw.flushHeaders();
    timer.at('headers');

    const encoder = new TextEncoder();
    let firstTextSent = false;
    const send = (obj: unknown) => {
      if (!firstTextSent && (obj as { type?: string; content?: string }).type === 'text' && (obj as { content?: string }).content) {
        firstTextSent = true;
        timer.at('first_text');
      }
      return reply.raw.write(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
    };
    // PERF.2 — fin de requête : durées des étapes dans le journal et en commentaire SSE (ignoré par le client).
    const endTiming = () => {
      timer.at('end');
      reply.raw.write(encoder.encode(`: timing ${JSON.stringify(timer.toJSON())}\n\n`));
      return timer.toJSON();
    };
    // VERIF.2 — signe de vie toutes les 5 s (commentaire SSE, ignoré par le client mais qui réarme son délai
    // d'inactivité) : un LLM local lent (qwen2.5:7b : premier mot jusqu'à ~30 s) n'est pas coupé par le navigateur.
    // Le délai du serveur (LLM_FIRST_TOKEN_TIMEOUT_MS) reste la limite : au-delà, un message d'erreur est envoyé.
    // PERF.2 : armé dès les en-têtes (avant la recherche).
    const heartbeat = setInterval(() => { reply.raw.write(encoder.encode(': attente\n\n')); }, 5000);
    reply.raw.on('close', () => clearInterval(heartbeat));
    const finish = (log: Record<string, unknown>) => {
      fastify.log.info({ ...log, timing: endTiming() }, 'chat sse');
      clearInterval(heartbeat);
      reply.raw.end();
      return reply;
    };
    if (useRag && isContentQuestion(lastUser)) send({ type: 'status', step: 'search' });

    // NEXORA-KT (après redémarrage) : profil recalculé une fois si l'historique existe en base.
    // RAG.1 — passages des cours, seulement pour un compte connecté et dans SES matières (filtre avant classement).
    // DEFI.1 / ENTRAÎNEMENT / AGENTS — contextes du défi, de la question d'entraînement et des quiz en cours.
    // PERF.2 — ces lectures sont indépendantes : lancées EN PARALLÈLE (avant : l'une après l'autre).
    const tRag = Date.now();
    let cards: SourceCard[] = [];
    let passageSubjects: string[] = [];
    let rag: { status: 'found' | 'none' | 'off'; mode: string | null; degraded: string | null; calibrated: boolean; ms: number } = { status: 'off', mode: null, degraded: null, calibrated: false, ms: 0 };
    let challenge = null as ChallengeChatContext | null;
    let practice = null as PracticeChatContext | null;
    let quizzes: ActiveQuiz[] = [];
    try {
      await Promise.all([
        timer.time('kt', () => ensureKtProfile(kid, ktHistoryStore, ktClient, ktCatalogue)),
        useRag ? (async () => {
          try {
            const subjectIds = (await timer.time('subjects', () => subjectsOfUser(db!, viewerId!))).map((s) => s.id);
            const r = await timer.time('search', () => ragSearch!.search(lastUser, subjectIds, config.RAG_TOP_K, 30, { viewerId }));
            timer.add('search_embed', r.timings.embedMs);
            timer.add('search_lexical', r.timings.lexicalMs);
            timer.add('search_dense', r.timings.denseMs);
            cards = sourceCards(r.hits);
            passageSubjects = r.hits.filter((h) => h.relevant).map((h) => h.subjectId);
            rag = { status: cards.length ? 'found' : 'none', mode: r.mode, degraded: r.degraded, calibrated: ragSearch!.settings.calibrated, ms: Date.now() - tRag };
          } catch (err) {
            fastify.log.warn({ err: (err as Error).message }, 'recherche RAG impossible');
            rag = { status: 'off', mode: null, degraded: 'recherche indisponible', calibrated: false, ms: Date.now() - tRag };
          }
        })() : null,
        challengeId && db && who.ok && who.userId && who.role ? (async () => {
          try {
            challenge = await timer.time('challenge', () => challengeChatContext(db!, { userId: who.userId!, role: who.role!, key: who.key }, challengeId));
          } catch (err) {
            fastify.log.warn({ err: (err as Error).message }, 'contexte de défi indisponible');
          }
        })() : null,
        practiceId && db && who.ok && who.userId ? (async () => {
          try {
            practice = await timer.time('practice', () => practiceChatContext(db!, who.userId!, practiceId));
          } catch (err) {
            fastify.log.warn({ err: (err as Error).message }, 'contexte d’entraînement indisponible');
          }
        })() : null,
        // AGENTS — agent pédagogique : règles de l'enseignant pendant un quiz en cours (étudiant connecté).
        db && who.ok && who.userId && who.role === 'student' ? (async () => {
          try {
            quizzes = await timer.time('quiz', async () => activeQuizzes(db!, who.userId!, await studentIdFor(db!, who.key)));
          } catch (err) {
            fastify.log.warn({ err: (err as Error).message }, 'quiz en cours illisibles');
          }
        })() : null,
      ]);
    } catch (err) {
      fastify.log.warn({ err: (err as Error).message }, 'préparation de la réponse impossible');
      send({ type: 'error', code: 'CHAT_PREPARE_ERROR', error: 'Une erreur est survenue pendant la préparation de la réponse.' });
      return finish({ error: 'CHAT_PREPARE_ERROR' });
    }
    const tPrompt = performance.now();
    const quiz: QuizDecision = quizDecision(lastUser, quizzes, passageSubjects);
    const fullMessages = [
      { role: 'system' as const, content: withKtProfile(defaultSystemPrompt, kid, ktHistoryStore) + ragInstructions(cards, rag.status !== 'off') + (challenge ? challengeInstructions(challenge) : '') + (practice ? practiceInstructions(practice) : '') + (quiz.kind === 'instruct' ? quizInstructions(quiz.quizzes, neutralize) : '') },
      // VERIF.3 — exemple de citation en situation, seulement quand des passages sont fournis (hors défi).
      ...(cards.length && !challenge && !practice ? citationFewShot() : []),
      ...messages
    ];
    timer.add('prompt', performance.now() - tPrompt);

    // AGENTS — question d'un quiz en cours (ou matière bloquée par l'enseignant) : refus du serveur, sans LLM et
    // AVANT l'envoi des passages (les extraits du cours seraient aussi une aide).
    if (quiz.kind === 'refuse') {
      send({ type: 'quiz', quiz: quiz.quiz.title, policy: quiz.quiz.policy });
      send({ type: 'text', content: quiz.message });
      return finish({ quiz: { id: quiz.quiz.id, policy: quiz.quiz.policy, refused: true } });
    }
    // Sources AVANT la réponse (PERF.2 : dès que la recherche et la décision de quiz sont connues) : l'interface les
    // affiche même si le LLM ne répond pas (mode dégradé). « Aucun passage » n'est affiché que pour une question de
    // contenu (pas pour « Bonjour »).
    if (rag.status === 'found' || (rag.status === 'none' && isContentQuestion(lastUser) && !challengeId && !practiceId)) send({ type: 'sources', status: rag.status, mode: rag.mode, degraded: rag.degraded, calibrated: rag.calibrated, sources: cards });
    const citations = new CitationFilter(cards.length);
    // VERIF.3 — passages trouvés : pas de citation, pas de réponse (sauf discussion de défi, dont le défi est la source).
    // Question d'entraînement corrigée : le corrigé et le passage du cours sont la source (comme un défi).
    const gate = new CitedAnswerGate(citations, cards.length > 0 && !challenge && !practice);
    let llmFailed = false;
    let withheld = false;
    // VERIF.2 — aucune source pour une question de contenu : réponse fixe du serveur, pas de génération.
    // Discussion de défi : le défi lui-même est la source, pas d'abstention.
    if (challengeId) send({ type: 'challenge', status: challenge ? 'ok' : 'not_found', title: challenge?.title ?? null, solved: challenge?.solved ?? null });
    if (practiceId) send({ type: 'practice', status: practice ? 'ok' : 'not_found', document: practice?.documentTitle ?? null, position: practice?.position ?? null });
    if (rag.status === 'none' && isContentQuestion(lastUser) && !challenge && !practice) {
      send({ type: 'text', content: ABSTAIN_MESSAGE });
      return finish({ rag: { status: rag.status, mode: rag.mode, msSearch: rag.ms, abstained: true } });
    }
    // PERF.2 — état « je rédige… » pendant la génération (la réponse appuyée sur le cours est retenue jusqu'à sa
    // première citation valide).
    if (gate.enabled) send({ type: 'status', step: 'writing' });

    // Log LLM provider config for debugging (sanitized)
    if (llmProvider.name === 'openai-compatible') {
      let sanitizedUrl: string | undefined = process.env.OPENAI_BASE_URL;
      if (sanitizedUrl) {
        try {
          const parsed = new URL(sanitizedUrl);
          parsed.password = '';
          parsed.username = '';
          sanitizedUrl = parsed.toString();
        } catch {
          sanitizedUrl = sanitizedUrl.replace(/:[^@]+@/, ':***@');
        }
      }
      fastify.log.info({ 
        baseUrl: sanitizedUrl,
        model: process.env.OPENAI_MODEL 
      }, 'OpenAI-compatible provider config');
    }

    // C5 LOT 2C — instrumentation latence (pino) : 1er token, total, tailles.
    const t0 = Date.now();
    let firstChunkMs: number | null = null;
    let outChars = 0;
    const promptChars = fullMessages.reduce((n, m) => n + m.content.length, 0);

    try {
      // VERIF.3 — réponse appuyée sur des passages : température basse (0.2), la même que rag:eval, pour que la
      // mesure corresponde à l'application (le 25/11, l'évaluation à 0.2 et l'application à 0.7 divergeaient).
      for await (const chunk of llmProvider.streamChat(fullMessages, cards.length ? { temperature: RAG_TEMPERATURE } : {})) {
        if (firstChunkMs === null) { firstChunkMs = Date.now() - t0; timer.at('llm_first'); }
        if (chunk.type === 'text' && chunk.content) outChars += chunk.content.length;
        if (chunk.type === 'error') {
          llmFailed = true;
          fastify.log.warn({
            code: chunk.code || 'LLM_STREAM_ERROR',
            model: config.OPENAI_MODEL,
            msTotal: Date.now() - t0
          }, 'LLM error chunk emitted');
        }
        if (chunk.type === 'text' && chunk.content && cards.length) {
          const visible = gate.push(chunk.content);
          if (visible) send({ ...chunk, content: visible });
          continue;
        }
        if (chunk.type === 'error' && cards.length) {
          // LLM indisponible mais passages trouvés : on le dit, les passages restent affichés.
          send({ ...chunk, error: `${chunk.error ?? 'Le tuteur ne peut pas répondre pour le moment.'} Les passages de vos cours trouvés pour cette question restent affichés.` });
          continue;
        }
        send(chunk);
      }
      if (!llmFailed) {
        const end = gate.finish();
        withheld = end.withheld;
        if (end.text) send({ type: 'text', content: end.text });
      }
      if (cards.length && !llmFailed) send({ type: 'citations', cited: [...citations.cited].sort((a, b) => a - b), invalid: citations.invalid, withheld });
    } catch (error) {
      llmFailed = true;
      fastify.log.warn({
        code: 'LLM_STREAM_ERROR',
        model: config.OPENAI_MODEL,
        msTotal: Date.now() - t0
      }, 'LLM stream catch error');
      const errorData = `data: ${JSON.stringify({
        type: 'error',
        code: 'LLM_STREAM_ERROR',
        error: cards.length
          ? 'Le tuteur ne peut pas rédiger de réponse pour le moment. Les passages de vos cours trouvés pour cette question restent affichés.'
          : 'Une erreur est survenue pendant la génération.'
      })}\n\n`;
      reply.raw.write(encoder.encode(errorData));
    } finally {
      // Modèle seul (nom public, jamais de clé).
      fastify.log.info({
        model: config.OPENAI_MODEL,
        msFirstChunk: firstChunkMs,
        msTotal: Date.now() - t0,
        promptChars,
        outChars,
        rag: { status: rag.status, mode: rag.mode, degraded: rag.degraded, msSearch: rag.ms, passages: cards.length, cited: [...citations.cited], invalidCitations: citations.invalid, llmFailed, withheld },
        timing: endTiming(),
      }, 'chat sse');
      clearInterval(heartbeat);
      reply.raw.end();
    }

    return reply;
  });
};
