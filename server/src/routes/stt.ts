import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

const sttSchema = z.object({
  mimeType: z.string().optional()
});

export const sttRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post('/stt', async (request, reply) => {
    const { mimeType } = sttSchema.parse(request.body);
    
    reply.status(501).send({ 
      error: 'STT not implemented yet',
      mimeType
    });
  });
};