import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const ttsSchema = z.object({
  text: z.string().min(1).max(5000),
  voice: z.string().optional()
});

export const ttsRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/tts', async (request, reply) => {
    const { text, voice } = ttsSchema.parse(request.body);
    
    reply.status(501).send({ 
      error: 'TTS not implemented yet',
      text,
      voice
    });
  });
};