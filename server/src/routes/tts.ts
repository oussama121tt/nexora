import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { synthesizeWithFallback } from '../providers/tts/index.js';

const ttsSchema = z.object({
  text: z.string().min(1).max(500),
  voice: z.string().optional()
});

export const ttsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('onRequest', async (request, _reply) => {
    fastify.log.info({ body: request.body }, 'TTS request body');
  });

  fastify.post('/tts', async (request, reply) => {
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
      const result = await synthesizeWithFallback(text, voice);

      // Convert ArrayBuffer to base64 for JSON response
      const audioBase64 = Buffer.from(result.audio).toString('base64');

      reply.send({
        audio: audioBase64,
        mime: result.mime,
        durationMs: result.durationMs,
        timing: result.timing,
        fallback: result.fallback,
        cached: result.cached
      });
    } catch (error) {
      const err = error as Error;
      reply.status(500).send({
        error: 'TTS synthesis failed',
        code: 'TTS_ERROR',
        message: err.message
      });
    }
  });
};