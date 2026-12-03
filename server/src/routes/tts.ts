import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { getTTSStatus, synthesizeWithFallback } from '../providers/tts/index.js';
import { allowAnonymous, sessionDeps } from '../kt/runtime.js';
import { identityOf } from '../auth/session.js';

const ttsSchema = z.object({
  text: z.string().min(1).max(500),
  voice: z.string().optional()
});

export const ttsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/tts/status', async () => getTTSStatus());

  fastify.post('/tts', async (request, reply) => {
    // VERIF.1 — même règle que la dictée et la discussion : compte connecté, ou session de démonstration si le mode
    // démo est autorisé. Avant : aucune vérification (synthèse payante utilisable par n'importe qui).
    const who = await identityOf(sessionDeps, request);
    if (!who.ok && !allowAnonymous) return reply.status(401).send({ error: 'connexion requise', code: 'UNAUTHENTICATED' });
    const parseResult = ttsSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        error: 'Invalid request body',
        code: 'VALIDATION_ERROR',
        issues: parseResult.error.issues
      });
    }

    const { text, voice } = parseResult.data;

    try {
      const result = await synthesizeWithFallback(text, voice, undefined, undefined, (provider, details) => {
        fastify.log.error({ provider, status: details.status, body: details.body }, 'TTS provider fallback');
      });

      // Convert ArrayBuffer to base64 for JSON response
      const audioBase64 = Buffer.from(result.audio).toString('base64');

      reply.send({
        audio: audioBase64,
        mime: result.mime,
        durationMs: result.durationMs,
        timing: result.timing,
        provider: result.provider,
        fallback: result.fallback,
        fallbackReason: result.fallbackReason,
        cached: result.cached
      });
    } catch (error) {
      const err = error as Error;
      fastify.log.error({ provider: 'configured', error: err.message }, 'TTS provider failed');
      reply.status(500).send({
        error: 'TTS synthesis failed',
        code: 'TTS_ERROR',
        message: err.message
      });
    }
  });
};