import "./net/ipFamily.js"; // NET.1 : réglages réseau avant toute connexion
import 'dotenv/config';
import Fastify from 'fastify';
import type { FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import staticFiles from '@fastify/static';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { chatRoutes } from './routes/chat.js';
import { ttsRoutes } from './routes/tts.js';
import { getLlmStatus } from './routes/llmStatus.js';
import { ktRoutes } from './routes/kt.js';
import { interactionsRoutes, PostgresInteractionsRepo } from './routes/interactions.js';
import { allowAnonymous, auth, authPool, db, ktClient, ktHistoryStore, ktStoreKind, sessionDeps } from './kt/runtime.js';
import { closeDb } from './db/pool.js';
import { authMountPlugin, registerPlugin } from './routes/authRoutes.js';
import { meRoutes } from './routes/me.js';
import { teacherRoutes } from './routes/teacher.js';
import { adminRoutes } from './routes/admin.js';
import { identityOf } from './auth/session.js';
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

// UI.1 — pages de compte à adresse propre : en production, chaque adresse renvoie sa page HTML
// (Précédent/Suivant et rafraîchissement fonctionnent). En développement, Vite fait la même réécriture.
if (config.NODE_ENV === 'production') {
  for (const name of ['connexion', 'inscription', 'profil', 'prof', 'admin']) {
    fastify.get(`/${name}`, (_request, reply) => reply.sendFile(`${name}.html`));
  }
}

fastify.register(chatRoutes, { prefix: '/api' });
fastify.register(ttsRoutes, { prefix: '/api' });
// NEXORA-KT — lien avec le moteur de Knowledge Tracing (voir docs/KT.md)
// AUTH.1 — identité : connecté → son étudiant ; sinon démo (si autorisée) ; sinon 401.
const identity = (request: FastifyRequest) => identityOf(sessionDeps, request);
fastify.register(ktRoutes({ client: ktClient, store: ktHistoryStore, debug: config.NODE_ENV !== 'production', identity }), { prefix: '/api' });
// DB.1 — enregistrement générique des réponses (exercice, défi, quiz) : nécessite la base.
fastify.register(interactionsRoutes({ repo: db ? new PostgresInteractionsRepo(db) : null, identity }), { prefix: '/api' });

// AUTH.1 — comptes : Better Auth (/api/auth/*), inscription avec code professeur, /api/me, tableau de bord, administration.
if (auth) fastify.register(authMountPlugin(auth), { prefix: '/api' });
if (auth && db) fastify.register(registerPlugin({ auth, sql: db }), { prefix: '/api' });
fastify.register(meRoutes({ session: sessionDeps, store: ktHistoryStore, client: ktClient }), { prefix: '/api' });
if (db) {
  fastify.register(teacherRoutes({ session: sessionDeps, sql: db, store: ktHistoryStore, client: ktClient }), { prefix: '/api' });
  fastify.register(adminRoutes({ session: sessionDeps, sql: db }), { prefix: '/api' });
}
// Fermeture propre du pool Postgres à l'arrêt du serveur.
fastify.addHook('onClose', async () => {
  await closeDb(db);
  await authPool?.end().catch(() => undefined);
});
fastify.log.info({ ktStore: ktStoreKind, database: db ? 'configurée' : 'absente' }, 'stockage');
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void fastify.close().finally(() => process.exit(0));
  });
}

// STT route with manual multipart handling (no global multipart plugin)
await fastify.register(async (fastify) => {
  fastify.post('/api/stt', async (request, reply) => {
    if (config.STT_PROVIDER !== 'whisper' || !config.OPENAI_API_KEY) {
      return reply.status(501).send({
        error: 'STT server not configured, use Web Speech on client',
        code: 'STT_NOT_CONFIGURED'
      });
    }

    const contentType = request.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      return reply.status(400).send({ error: 'Content-Type must be multipart/form-data', code: 'INVALID_CONTENT_TYPE' });
    }

    const boundary = contentType.split('boundary=')[1];
    if (!boundary) {
      return reply.status(400).send({ error: 'Missing boundary in multipart content-type', code: 'MISSING_BOUNDARY' });
    }

    // Collect all chunks
    const chunks: Buffer[] = [];
    for await (const chunk of request.raw) {
      chunks.push(chunk);
    }
    const buffer = Buffer.concat(chunks);
    
    // Simple multipart parsing
    const boundaryBuffer = Buffer.from(`--${boundary}`);
    const parts = splitBuffer(buffer, boundaryBuffer);
    
    let audioBuffer: Buffer | null = null;
    let mimeType = 'audio/wav';
    
    for (const part of parts) {
      const headerEnd = part.indexOf('\r\n\r\n');
      if (headerEnd === -1) continue;
      
      const headers = part.slice(0, headerEnd).toString();
      const content = part.slice(headerEnd + 4, part.length - 2); // Remove \r\n at end
      
      if (headers.includes('name="audio"')) {
        audioBuffer = content;
        const contentTypeMatch = headers.match(/content-type:\s*([^\r\n]+)/i);
        if (contentTypeMatch) {
          mimeType = contentTypeMatch[1].trim();
        }
      }
    }
    
    if (!audioBuffer) {
      return reply.status(400).send({ error: 'No audio file provided', code: 'NO_AUDIO_FILE' });
    }
    
    if (audioBuffer.length > 10 * 1024 * 1024) {
      return reply.status(413).send({ error: 'File too large (max 10MB)', code: 'FILE_TOO_LARGE' });
    }

    const formDataBody = new FormData();
    const blob = new Blob([new Uint8Array(audioBuffer)], { type: mimeType });
    formDataBody.append('file', blob, 'audio.wav');
    formDataBody.append('model', config.OPENAI_STT_MODEL || 'whisper-1');
    formDataBody.append('language', 'fr');

    try {
      const response = await fetch(`${config.OPENAI_BASE_URL || 'https://api.openai.com/v1'}/audio/transcriptions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.OPENAI_API_KEY}`
        },
        body: formDataBody
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Whisper error: ${response.status} ${errorText}`);
      }

      const result = await response.json();
      reply.send({ text: result.text });
    } catch (error) {
      const err = error as Error;
      fastify.log.error({ error: err.message.replace(/sk-[A-Za-z0-9_-]{8,}/gi, '[redacted]') }, 'STT transcription failed');
      reply.status(500).send({
        error: 'STT transcription failed',
        code: 'STT_ERROR'
      });
    }
  });
});

fastify.get('/health', async () => ({ status: 'ok' }));
// UI.2 — annonce du mode démo (sans compte) : le bouton « Continuer sans compte » n'apparaît que si true.
fastify.get('/api/account-mode', async () => ({ demo: allowAnonymous }));

// db : "disabled" (aucune DATABASE_URL), "ok" ou "error" (SELECT 1 borné à 3 s). Aucun détail de connexion.
async function dbStatus(): Promise<'ok' | 'disabled' | 'error'> {
  if (!db) return 'disabled';
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      db`select 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('délai')), 3000);
      }),
    ]);
    return 'ok';
  } catch {
    return 'error';
  } finally {
    clearTimeout(timer);
  }
}
fastify.get('/api/health', async () => ({ ...getLlmStatus(), db: await dbStatus() }));
fastify.get('/api/llm/status', async () => getLlmStatus());

try {
  await fastify.listen({ port: config.PORT, host: '0.0.0.0' });
  fastify.log.info(`Server running on http://localhost:${config.PORT}`);
} catch (err) {
  const error = err as { code?: string };
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.PORT} is already in use. Please change PORT in .env or stop the process using this port.`);
  } else {
    fastify.log.error(err);
  }
  process.exit(1);
}

function splitBuffer(buffer: Buffer, separator: Buffer): Buffer[] {
  const result: Buffer[] = [];
  let start = 0;
  let index = buffer.indexOf(separator);
  
  while (index !== -1) {
    result.push(buffer.slice(start, index));
    start = index + separator.length;
    index = buffer.indexOf(separator, start);
  }
  
  // Add the last part
  result.push(buffer.slice(start));
  
  return result;
}