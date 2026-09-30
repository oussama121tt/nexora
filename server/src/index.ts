import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import staticFiles from '@fastify/static';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { chatRoutes } from './routes/chat.js';
import { ttsRoutes } from './routes/tts.js';
import { sttRoutes } from './routes/stt.js';
import { config } from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const fastify = Fastify({ logger: true });

await fastify.register(cors, {
  origin: true,
  methods: ['GET', 'POST', 'OPTIONS']
});

if (config.NODE_ENV === 'production') {
  fastify.register(staticFiles, {
    root: join(__dirname, '../client/dist'),
    prefix: '/'
  });
}

fastify.register(chatRoutes, { prefix: '/api' });
fastify.register(ttsRoutes, { prefix: '/api' });
fastify.register(sttRoutes, { prefix: '/api' });

fastify.get('/health', async () => ({ status: 'ok' }));

try {
  await fastify.listen({ port: config.PORT, host: '0.0.0.0' });
  fastify.log.info(`Server running on http://localhost:${config.PORT}`);
} catch (err) {
  fastify.log.error(err);
  process.exit(1);
}