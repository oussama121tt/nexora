import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getLLMProvider } from '../providers/llm/index.js';
import { config } from '../config.js';
import { ktCatalogue, ktClient, ktHistoryStore } from '../kt/runtime.js';
import { ensureKtProfile } from '../kt/ensureProfile.js';
import { withKtProfile } from '../kt/store.js';
import { allowAnonymous, sessionDeps } from '../kt/runtime.js';
import { identityOf } from '../auth/session.js';
import { tutorContextBlock, tutorExerciseContextSchema } from '../exercises/tutorContext.js';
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
  // CAT.2 — contexte d'exercice pour ce tour (proposé, aucun, ou verdict établi par le serveur).
  exerciseContext: tutorExerciseContextSchema.optional()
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

    const { messages } = parseResult.data;
    
    const llmProvider = getLLMProvider();
    // A2: Toujours le prompt tuteur du serveur, systemPrompt client ignoré
    // NEXORA-KT — profil de maîtrise ajouté seulement si la session a des réponses KT (sinon inchangé).
    // AUTH.1 — identité : connecté → son étudiant ; sinon démo si autorisée ; sinon 401.
    const who = await identityOf(sessionDeps, request);
    if (!who.ok && !allowAnonymous) return reply.status(401).send({ error: 'connexion requise', code: 'UNAUTHENTICATED' });
    const kid = who.ok ? who.key : undefined;
    // NEXORA-KT (après redémarrage) : profil recalculé une fois si l'historique existe en base.
    await ensureKtProfile(kid, ktHistoryStore, ktClient, ktCatalogue);
    // CAT.2 — exercice proposé / aucun exercice / verdict : ajouté à la fin du prompt pour ce tour seulement.
    const exerciseBlock = tutorContextBlock(parseResult.data.exerciseContext);
    const systemContent = withKtProfile(defaultSystemPrompt, kid, ktHistoryStore) + (exerciseBlock ? `\n\n${exerciseBlock}` : '');
    const fullMessages = [
      { role: 'system' as const, content: systemContent },
      ...messages
    ];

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

    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.flushHeaders();

    const encoder = new TextEncoder();

    // C5 LOT 2C — instrumentation latence (pino) : 1er token, total, tailles.
    const t0 = Date.now();
    let firstChunkMs: number | null = null;
    let outChars = 0;
    const promptChars = fullMessages.reduce((n, m) => n + m.content.length, 0);

    try {
      for await (const chunk of llmProvider.streamChat(fullMessages)) {
        if (firstChunkMs === null) firstChunkMs = Date.now() - t0;
        if (chunk.type === 'text' && chunk.content) outChars += chunk.content.length;
        if (chunk.type === 'error') {
          fastify.log.warn({
            code: chunk.code || 'LLM_STREAM_ERROR',
            model: config.OPENAI_MODEL,
            msTotal: Date.now() - t0
          }, 'LLM error chunk emitted');
        }
        const data = `data: ${JSON.stringify(chunk)}\n\n`;
        reply.raw.write(encoder.encode(data));
      }
    } catch (error) {
      fastify.log.warn({
        code: 'LLM_STREAM_ERROR',
        model: config.OPENAI_MODEL,
        msTotal: Date.now() - t0
      }, 'LLM stream catch error');
      const errorData = `data: ${JSON.stringify({
        type: 'error',
        code: 'LLM_STREAM_ERROR',
        error: 'Une erreur est survenue pendant la génération.'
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
      }, 'chat sse');
      reply.raw.end();
    }

    return reply;
  });
};