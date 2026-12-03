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
import { subjectRoutes } from './routes/subjects.js';
import { exerciseRoutes } from './routes/exercises.js';
import { teacherExerciseRoutes } from './routes/teacherExercises.js';
import { assessmentRoutes } from './routes/assessments.js';
import { AgentCoordinator } from './agents/coordinator.js';
import { suiviAgent } from './agents/suivi.js';
import { agentRoutes } from './routes/agents.js';
import { teacherCourseRoutes } from './routes/teacherCourses.js';
import { TesseractOcr } from './rag/ocr.js';
import { practiceRoutes } from './routes/practice.js';
import { PracticeJobs } from './practice/jobs.js';
import { EmbedQueue, uploadDirDefault } from './rag/uploads.js';
import { OllamaEmbedder } from './rag/embed.js';
import { challengeRoutes } from './routes/challenges.js';
import { teacherChallengeRoutes } from './routes/teacherChallenges.js';
import { challengeLlmFromConfig, jsonLlmFor } from './challenges/llmJson.js';
import { ContentJobs } from './agents/contentGen.js';
import { teacherAiContentRoutes } from './routes/teacherAiContent.js';
import { explanationRoutes } from './routes/explanations.js';
import { teacherAssessmentRoutes } from './routes/teacherAssessments.js';
import { CodeRunner } from './learning/codeRunner.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { AttemptService } from './learning/attemptService.js';
import { learningEvents } from './learning/events.js';
import { identityOf } from './auth/session.js';
import { config } from './config.js';
import { warmUp } from './perf/warmup.js';
import { ragSearch } from './rag/runtime.js';
import { readFileSync } from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** PERF.2 — début du prompt du tuteur (même fichier que routes/chat.ts) : Ollama le garde en cache après le préchauffage. */
function tutorSystemPrompt(): string {
  try { return readFileSync(join(__dirname, '../prompts/system.fr.md'), 'utf-8'); } catch { return 'Tu es un assistant utile et bienveillant.'; }
}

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
  for (const name of ['connexion', 'inscription', 'profil', 'prof', 'admin', 'exercices', 'evaluations', 'tableau-de-bord', 'defis', 'entrainement']) {
    fastify.get(`/${name}`, (_request, reply) => reply.sendFile(`${name}.html`));
  }
  // EX.2 — pages à deux niveaux d'adresse.
  fastify.get('/prof/exercices', (_request, reply) => reply.sendFile('prof-exercices.html'));
  fastify.get('/prof/evaluations', (_request, reply) => reply.sendFile('prof-evaluations.html'));
  fastify.get('/prof/defis', (_request, reply) => reply.sendFile('prof-defis.html'));
  fastify.get('/prof/cours', (_request, reply) => reply.sendFile('prof-cours.html'));
}

fastify.register(chatRoutes, { prefix: '/api' });
fastify.register(ttsRoutes, { prefix: '/api' });
// NEXORA-KT — lien avec le moteur de Knowledge Tracing (voir docs/KT.md)
// AUTH.1 — identité : connecté → son étudiant ; sinon démo (si autorisée) ; sinon 401.
const identity = (request: FastifyRequest) => identityOf(sessionDeps, request);
// SEC.1 — réponses auto-déclarées réservées aux sessions de démonstration (KT_SELF_REPORT, défaut « demo »).
fastify.register(ktRoutes({ client: ktClient, store: ktHistoryStore, debug: config.NODE_ENV !== 'production', identity, catalogue: ktCatalogue, selfReport: config.KT_SELF_REPORT }), { prefix: '/api' });
// DB.1 — enregistrement générique des réponses (exercice, défi, quiz) : nécessite la base.
fastify.register(interactionsRoutes({ repo: db ? new PostgresInteractionsRepo(db, config.KT_CATALOG) : null, identity, selfReport: config.KT_SELF_REPORT }), { prefix: '/api' });

// AUTH.1 — comptes : Better Auth (/api/auth/*), inscription avec code professeur, /api/me, tableau de bord, administration.
if (auth) fastify.register(authMountPlugin(auth), { prefix: '/api' });
if (auth && db) fastify.register(registerPlugin({ auth, sql: db }), { prefix: '/api' });
fastify.register(meRoutes({ session: sessionDeps, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue }), { prefix: '/api' });
// EX.4 — exécuteur Python isolé (Pyodide dans un processus restreint) ; désactivable par CODE_RUNNER=off.
let codeRunner: CodeRunner | undefined;
if (config.CODE_RUNNER === 'pyodide') {
  try {
    codeRunner = new CodeRunner({ timeoutMs: config.CODE_RUNNER_TIMEOUT_MS });
    codeRunner.warmUp();
  } catch (err) {
    fastify.log.warn({ err }, 'exécuteur Python indisponible : exercices de programmation non corrigés');
  }
}
if (db) {
  fastify.register(teacherRoutes({ session: sessionDeps, sql: db, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue, gradedOnly: ktStoreKind === 'postgres' && config.KT_SELF_REPORT === 'demo' }), { prefix: '/api' });
  fastify.register(adminRoutes({ session: sessionDeps, sql: db }), { prefix: '/api' });
  // PH2.2 — matières, niveaux, inscriptions (docs/MATIERES.md).
  fastify.register(subjectRoutes({ session: sessionDeps, sql: db, ktCatalog: config.KT_CATALOG }), { prefix: '/api' });
  // EX.1 — exercices côté étudiant, corrigés par le serveur, reliés à simpleKT (docs/EXERCICES.md).
  fastify.register(exerciseRoutes({ session: sessionDeps, sql: db, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue, catalog: config.KT_CATALOG, events: learningEvents, codeRunner }), { prefix: '/api' });
  // EX.2 — banque d'exercices de l'enseignant.
  fastify.register(teacherExerciseRoutes({ session: sessionDeps, sql: db, codeGrading: Boolean(codeRunner) }), { prefix: '/api' });
  // EX.3 — quiz : étudiant et enseignant (même service de tentative que les exercices).
  const attemptService = new AttemptService({ sql: db, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue, catalog: config.KT_CATALOG, events: learningEvents, codeRunner });
  fastify.register(assessmentRoutes({ session: sessionDeps, sql: db, attempts: attemptService, catalog: config.KT_CATALOG, events: learningEvents }), { prefix: '/api' });
  // DASH.1 — tableau de bord de l'étudiant (page d'arrivée après connexion).
  fastify.register(dashboardRoutes({ session: sessionDeps, sql: db, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue }), { prefix: '/api' });
  fastify.register(teacherAssessmentRoutes({ session: sessionDeps, sql: db, codeGrading: Boolean(codeRunner) }), { prefix: '/api' });
  // DEFI.1 — défis : l'IA propose (vérifié par exécution), l'enseignant publie ; points, badges, classement (docs/DEFIS.md).
  fastify.register(challengeRoutes({ session: sessionDeps, sql: db, store: ktHistoryStore, client: ktClient, catalogue: ktCatalogue, catalog: config.KT_CATALOG, events: learningEvents, codeRunner }), { prefix: '/api' });
  const challengeLlm = challengeLlmFromConfig();
  // AGENTS — coordination (journal agent_runs, un traitement par tentative) et agent de suivi (docs/AGENTS.md).
  const agentCoordinator = new AgentCoordinator(db, [suiviAgent]);
  agentCoordinator.attach(learningEvents);
  agentCoordinator.start(config.AGENT_SWEEP_MINUTES * 60_000);
  fastify.register(agentRoutes({ session: sessionDeps, sql: db }), { prefix: '/api' });
  // AGENTS — agent d'évaluation : explication d'une réponse incorrecte (modèle du tuteur, température basse).
  const explainLlm = jsonLlmFor(config.EXPLAIN_LLM_MODEL ?? config.OPENAI_MODEL, 120_000, 'l’explication des erreurs', 0.2);
  // AGENTS — agent d'évaluation : exercices et quiz proposés par l'IA (brouillons), même modèle que les défis.
  const contentLlm = jsonLlmFor(config.CHALLENGE_LLM_MODEL ?? config.OPENAI_MODEL, config.CHALLENGE_LLM_TIMEOUT_MS, 'la génération d’exercices');
  const contentJobs = contentLlm.llm ? new ContentJobs({ sql: db, llm: contentLlm.llm, runner: codeRunner ?? null }) : null;
  fastify.register(teacherAiContentRoutes({ session: sessionDeps, sql: db, jobs: contentJobs, reason: contentLlm.reason, codeGrading: Boolean(codeRunner) }), { prefix: '/api' });
  fastify.register(explanationRoutes({ session: sessionDeps, sql: db, llm: explainLlm.llm, llmReason: explainLlm.reason }), { prefix: '/api' });
  // RAG.2 — cours déposés par les enseignants (/prof/cours) : indexés aussitôt, vecteurs calculés en arrière-plan.
  const courseEmbeds = new EmbedQueue(db, config.RAG_ENABLED === '1' ? new OllamaEmbedder(config.RAG_EMBED_URL, config.RAG_EMBED_MODEL, config.RAG_EMBED_BATCH_TIMEOUT_MS, config.RAG_EMBED_KEEP_ALIVE) : null,
    (msg, extra) => fastify.log.info(extra ?? {}, msg));
  // RAG.3 — OCR des PDF scannés déposés (worker Tesseract créé au premier besoin, fermé avec le serveur).
  const courseOcr = config.RAG_OCR === 'on' ? new TesseractOcr(config.RAG_OCR_MIN_CONFIDENCE, config.RAG_OCR_MAX_PAGES) : undefined;
  fastify.addHook('onClose', async () => { await courseOcr?.close(); });
  fastify.register(teacherCourseRoutes({ session: sessionDeps, sql: db, uploadDir: config.RAG_UPLOAD_DIR ?? uploadDirDefault(join(__dirname, '..')), maxMb: config.RAG_UPLOAD_MAX_MB, embeds: courseEmbeds, ocr: courseOcr }), { prefix: '/api' });
  fastify.register(teacherChallengeRoutes({ session: sessionDeps, sql: db, llm: challengeLlm.llm, llmReason: challengeLlm.reason, codeRunner }), { prefix: '/api' });
  // ENTRAÎNEMENT — cours privés de l'étudiant et tests d'entraînement générés (docs/ENTRAINEMENT.md). Même modèle
  // que la génération des défis (7B conseillé) ; un test à la fois.
  const practiceLlm = jsonLlmFor(config.CHALLENGE_LLM_MODEL ?? config.OPENAI_MODEL, config.CHALLENGE_LLM_TIMEOUT_MS, 'la génération des tests d’entraînement');
  const practiceJobs = practiceLlm.llm ? new PracticeJobs({ sql: db, llm: practiceLlm.llm, runner: codeRunner ?? null }) : null;
  void PracticeJobs.closeInterrupted(db).catch((err) => fastify.log.warn({ err: (err as Error).message }, 'tests d’entraînement interrompus : mise à jour impossible'));
  fastify.register(practiceRoutes({
    session: sessionDeps, sql: db, uploadDir: config.RAG_UPLOAD_DIR ?? uploadDirDefault(join(__dirname, '..')), maxMb: config.RAG_UPLOAD_MAX_MB,
    embeds: courseEmbeds, ocr: courseOcr, jobs: practiceJobs, jobsReason: practiceLlm.reason, runner: codeRunner ?? null,
  }), { prefix: '/api' });
}
// Fermeture propre du pool Postgres à l'arrêt du serveur.
fastify.addHook('onClose', async () => {
  await codeRunner?.close();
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
  // PERF.2 — préchauffage APRÈS l'ouverture du port, sans l'attendre : le serveur répond tout de suite ; une
  // question posée pendant le chargement des vecteurs attend ce chargement au lieu d'en lancer un second.
  if (config.WARMUP === '1') {
    void warmUp({
      db,
      authPool,
      rag: ragSearch,
      llm: config.LLM_PROVIDER === 'openai-compatible' && config.OPENAI_API_KEY
        ? { baseUrl: config.OPENAI_BASE_URL, apiKey: config.OPENAI_API_KEY, model: config.OPENAI_MODEL, systemPrompt: tutorSystemPrompt(), keepAlive: config.LLM_KEEP_ALIVE }
        : null,
      log: (msg, extra) => fastify.log.info(extra ?? {}, msg),
    });
  }
} catch (err) {
  const error = err as { code?: string };
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.PORT} is already in use. Please change PORT in .env or stop the process using this port.`);
  } else {
    fastify.log.error(err);
  }
  process.exit(1);
}
