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
import { sttRoutes } from './routes/stt.js';
import { getLlmStatus } from './routes/llmStatus.js';
import { ktRoutes } from './routes/kt.js';
import { interactionsRoutes, PostgresInteractionsRepo } from './routes/interactions.js';
import { allowAnonymous, auth, authPool, db, ktCatalogue, ktClient, ktHistoryStore, ktStoreKind, sessionDeps } from './kt/runtime.js';
import { closeDb } from './db/pool.js';
import { authMountPlugin, registerPlugin } from './routes/authRoutes.js';
import { meRoutes } from './routes/me.js';
import { teacherRoutes } from './routes/teacher.js';
import { adminRoutes } from './routes/admin.js';
import { identityOf } from './auth/session.js';
import { exercisesRoutes } from './routes/exercises.js';
import { loadBank } from './exercises/bank.js';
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
fastify.register(ttsRoutes, { prefix: '/api', session: sessionDeps });
// NEXORA-KT — lien avec le moteur de Knowledge Tracing (voir docs/KT.md)
// AUTH.1 — identité : connecté → son étudiant ; sinon démo (si autorisée) ; sinon 401.
const identity = (request: FastifyRequest) => identityOf(sessionDeps, request);
fastify.register(ktRoutes({ client: ktClient, store: ktHistoryStore, debug: config.NODE_ENV !== 'production', identity, catalogue: ktCatalogue }), { prefix: '/api' });
// CAT.2 — moteur d'exercices : banque lue depuis content/python (lecture seule).
fastify.register(exercisesRoutes({ bank: loadBank(), client: ktClient, store: ktHistoryStore, catalogue: ktCatalogue, identity }), { prefix: '/api' });
// DB.1 — enregistrement générique des réponses (exercice, défi, quiz) : nécessite la base.
fastify.register(interactionsRoutes({ repo: db ? new PostgresInteractionsRepo(db, config.KT_CATALOG) : null, identity }), { prefix: '/api' });

// AUTH.1 — comptes : Better Auth (/api/auth/*), inscription avec code professeur, /api/me, tableau de bord, administration.
if (auth) fastify.register(authMountPlugin(auth), { prefix: '/api' });
if (auth && db) fastify.register(registerPlugin({ auth, sql: db }), { prefix: '/api' });
fastify.register(meRoutes({ session: sessionDeps, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue }), { prefix: '/api' });
if (db) {
  fastify.register(teacherRoutes({ session: sessionDeps, sql: db, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue }), { prefix: '/api' });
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

// VOIX.1 — dictée : POST /api/stt (routes/stt.ts)
fastify.register(sttRoutes, { prefix: '/api' });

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
