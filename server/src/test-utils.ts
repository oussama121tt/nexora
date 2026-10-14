import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import { chatRoutes } from './routes/chat.js';
import { ttsRoutes } from './routes/tts.js';
import { sttRoutes } from './routes/stt.js';
import { getLlmStatus } from './routes/llmStatus.js';

export async function buildApp() {
  const fastify = Fastify({ logger: false });

  await fastify.register(cors, {
    origin: true,
    methods: ['GET', 'POST', 'OPTIONS']
  });

  await fastify.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024
    }
  });

  fastify.register(chatRoutes, { prefix: '/api' });
  fastify.register(ttsRoutes, { prefix: '/api' });
  fastify.register(sttRoutes, { prefix: '/api' });

  fastify.get('/health', async () => ({ status: 'ok' }));
  fastify.get('/api/health', async () => getLlmStatus());
  fastify.get('/api/llm/status', async () => getLlmStatus());

  await fastify.ready();
  return fastify;
}