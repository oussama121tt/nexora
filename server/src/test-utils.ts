import Fastify from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import { chatRoutes } from './routes/chat.js';
import { ttsRoutes } from './routes/tts.js';
import { sttRoutes } from './routes/stt.js';
import { config } from './config.js';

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

  const getLlmStatus = () => {
    const isMock = config.LLM_PROVIDER === 'mock';
    const model = isMock
      ? 'mock-canned'
      : (config.LLM_PROVIDER === 'anthropic' ? config.ANTHROPIC_MODEL : config.OPENAI_MODEL);
    return {
      status: 'ok',
      provider: config.LLM_PROVIDER,
      model,
      mock: isMock
    };
  };

  fastify.get('/health', async () => ({ status: 'ok' }));
  fastify.get('/api/health', async () => getLlmStatus());
  fastify.get('/api/llm/status', async () => getLlmStatus());

  await fastify.ready();
  return fastify;
}