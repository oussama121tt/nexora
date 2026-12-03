import 'dotenv/config';
import { z } from 'zod';

/** PERF.2 — durée « keep_alive » d'Ollama : -1, 0, un nombre de secondes ou une durée (500ms, 30s, 10m, 2h). */
const KEEP_ALIVE_FORMAT = /^(-1|\d+(\.\d+)?(ms|s|m|h)?)$/;

export const envSchema = z.object({
  LLM_PROVIDER: z.enum(['openai-compatible', 'anthropic', 'mock', 'groq']).default('mock'),
  OPENAI_BASE_URL: z.string().url().default('https://api.openai.com/v1'),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-3-haiku-20240307'),
  TTS_PROVIDER: z.enum(['elevenlabs', 'openai', 'mock']).default('mock'),
  ELEVENLABS_API_KEY: z.string().optional(),
  // §2C.24 — pas d'ID par défaut non vérifié : à renseigner (voix française de votre bibliothèque, docs/TTS.md).
  ELEVENLABS_VOICE_ID: z.string().default(''),
  ELEVENLABS_MODEL: z.string().default('eleven_multilingual_v2'),
  // §2C.26 — réglages de voix ElevenLabs (noms optionnels ; défauts du code). Vitesse : paramètre
  // voice_settings.speed (défaut de l'API 1,0 ; borne exacte non documentée, à vérifier par mesure).
  ELEVENLABS_SPEED: z.coerce.number().positive().default(0.9),
  ELEVENLABS_STABILITY: z.coerce.number().min(0).max(1).default(0.6),
  ELEVENLABS_SIMILARITY: z.coerce.number().min(0).max(1).default(0.75),
  ELEVENLABS_STYLE: z.coerce.number().min(0).max(1).default(0),
  // §2C.24 — voix féminine par défaut (nova ; shimmer est l'autre choix féminin proposé).
  OPENAI_TTS_VOICE: z.string().default('nova'),
  // Instruction de langue/style, envoyée seulement si renseignée (modèles gpt-4o-mini-tts).
  OPENAI_TTS_INSTRUCTIONS: z.string().optional(),
  OPENAI_TTS_MODEL: z.string().default('tts-1'),
  // §2C.24 — point d'accroche Piper (non implémenté : pas de téléchargement, booléens seulement au statut).
  PIPER_PATH: z.string().optional(),
  PIPER_VOICE: z.string().optional(),
  // VOIX.1 — dictée : web-speech (pas de transcription serveur), openai-compatible (ex. Groq, même clé que le LLM),
  // mock (tests). « whisper » reste accepté comme alias de openai-compatible.
  // FIX.2 — sans valeur explicite (vide = absente), resolveSttProvider choisit selon LLM_PROVIDER et la clé.
  STT_PROVIDER: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['web-speech', 'openai-compatible', 'whisper', 'mock']).optional()),
  STT_MODEL: z.string().default('whisper-large-v3-turbo'),
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LLM_FIRST_TOKEN_TIMEOUT_MS: z.coerce.number().default(20000),
  LLM_IDLE_TIMEOUT_MS: z.coerce.number().default(12000),
  // NEXORA-KT — service simpleKT (ml/nexora-kt-simplekt, lancé par `npm run kt`).
  KT_URL: z.string().url().default('http://127.0.0.1:8765'),
  // Délai maximal par appel au service KT (ms). Au-delà : 503 avec reason "timeout".
  KT_TIMEOUT_MS: z.coerce.number().int().min(100).max(30000).default(2000),
  // KT.4b — catalogue du moteur actif : gi-v1 (Génie Informatique, défaut) ou assist09 (ancien modèle model/,
  // à définir avec KT_MODEL_DIR=model côté service). Seules les interactions de ce catalogue sont envoyées au moteur.
  KT_CATALOG: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['gi-v1', 'assist09']).default('gi-v1')),
  // DB.1 — Neon (Postgres). DATABASE_URL : application (avec pooling) ; DATABASE_URL_DIRECT : migrations
  // (sans pooling). Valeurs vides traitées comme absentes. Aucune valeur n'est journalisée (docs/DB.md).
  DATABASE_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  DATABASE_URL_DIRECT: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  // Base dédiée aux tests e2e et d'intégration (valeur jamais journalisée). Utilisée seulement si NEXORA_TEST_SERVER=1.
  DATABASE_URL_TEST: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  NEXORA_TEST_SERVER: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  // Historique KT : auto (postgres si DATABASE_URL est définie, sinon memory) | memory | postgres.
  KT_STORE: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['auto', 'memory', 'postgres']).default('auto')),
  // SEC.1 — réponses auto-déclarées (panneau KT ?kt=1, /api/interactions) :
  //   demo (défaut) : réservées aux sessions de démonstration anonymes ; pour un COMPTE, simpleKT ne lit que les
  //                   réponses corrigées par le serveur (exercices) ;
  //   all : comportement d'avant (tests e2e, mise au point). Voir docs/EXERCICES.md, section Sécurité.
  KT_SELF_REPORT: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['demo', 'all']).default('demo')),
  // RAG.1 — recherche dans les cours (docs/RAG.md). Seuils : à fixer avec npm run rag:eval ; vides = provisoires.
  RAG_ENABLED: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['1', '0']).default('1')),
  RAG_EMBED_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().default('http://localhost:11434')),
  RAG_EMBED_MODEL: z.preprocess((v) => (v === '' ? undefined : v), z.string().default('bge-m3')),
  RAG_EMBED_TIMEOUT_MS: z.coerce.number().int().min(500).max(120000).default(15000),
  // Calcul des vecteurs des cours déposés (arrière-plan, par lots) : plus long que pour une question, car Ollama peut
  // devoir charger bge-m3 (CPU) pendant que le modèle du tuteur occupe la mémoire. Constaté le 27/11 : 15 s ne suffisaient pas.
  RAG_EMBED_BATCH_TIMEOUT_MS: z.coerce.number().int().min(1000).max(600000).default(180000),
  RAG_TOP_K: z.coerce.number().int().min(1).max(10).default(4),
  // PERF.2 — durée pendant laquelle Ollama garde un modèle chargé après une requête (format Ollama : -1 = toujours,
  // 0 = aussitôt déchargé, 30s, 10m, 2h…). Vide (défaut) : le serveur n'envoie rien et le réglage d'Ollama
  // (OLLAMA_KEEP_ALIVE, 5 min par défaut) s'applique. LLM_KEEP_ALIVE n'est envoyé qu'à un LLM local (Ollama).
  RAG_EMBED_KEEP_ALIVE: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(KEEP_ALIVE_FORMAT).optional()),
  // PERF.2 — cache disque des vecteurs des passages (démarrage à froid) : dossier HORS du dépôt. Vide = dossier
  // local de l'utilisateur (%LOCALAPPDATA%\nexora\rag-vecteurs, ~/.cache/nexora/rag-vecteurs) ; « off » = sans cache disque.
  // PERF.2 — préchauffage au démarrage (base, vecteurs, bge-m3, modèle local du tuteur), sans bloquer l'écoute. 0 = aucun.
  WARMUP: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['1', '0']).default('1')),
  RAG_VECTOR_CACHE_DIR:z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  LLM_KEEP_ALIVE: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(KEEP_ALIVE_FORMAT).optional()),
  // RAG.2 — cours déposés par les enseignants : dossier des copies (vide = server/data/cours-deposes) et taille maximale.
  RAG_UPLOAD_DIR: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  RAG_UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(200).default(50),
  // AGENTS — intervalle de la vérification périodique de l'agent de suivi (inactivité), en minutes.
  // AGENTS — modèle de l'agent d'évaluation (explications) : vide = OPENAI_MODEL (celui du tuteur).
  EXPLAIN_LLM_MODEL: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  AGENT_SWEEP_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  RAG_THRESHOLD_DENSE: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().min(-1).max(1).optional()),
  RAG_THRESHOLD_LEXICAL: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.number().min(0).max(1).optional()),
  // RAG.3 — OCR des PDF scannés déposés par les enseignants (« on » / « off ») ; confiance minimale (0–100) et
  // nombre maximal de pages OCR par document. Valeurs par défaut de prudence, non calibrées (docs/RAG.md).
  RAG_OCR: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['on', 'off']).default('on')),
  RAG_OCR_MIN_CONFIDENCE: z.coerce.number().min(0).max(100).default(70),
  RAG_OCR_MAX_PAGES: z.coerce.number().int().min(1).max(500).default(40),
  // EX.4 — correction des exercices de programmation : « pyodide » (exécuteur isolé, server/runner) ou « off ».
  CODE_RUNNER: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['pyodide', 'off']).default('pyodide')),
  CODE_RUNNER_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(4000),
  // DEFI.1 — génération des défis par le LLM (docs/DEFIS.md). Modèle : vide = OPENAI_MODEL. Délai par proposition (CPU : lent).
  CHALLENGE_LLM_MODEL: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  CHALLENGE_LLM_TIMEOUT_MS: z.coerce.number().int().min(10000).max(1800000).default(600000),
  // AUTH.1 — Better Auth : secret de session (jamais écrit dans le code ni journalisé). Absent : pas de connexion.
  BETTER_AUTH_SECRET: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional()),
  // Démo sans compte (pseudonyme x-nexora-session). Défaut : vrai hors production.
  ALLOW_ANONYMOUS_DEMO: z.preprocess((v) => (v === '' ? undefined : v), z.string().optional()),
  BETTER_AUTH_URL: z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional()),
  // Tentatives de connexion par minute et par adresse (défaut 10). Relevé seulement par la suite e2e.
  AUTH_RATE_LIMIT_MAX: z.preprocess((v) => (v === '' || v === undefined ? undefined : Number(v)), z.number().int().min(1).max(100000).optional())
});

export interface DbChoice { url?: string; usingTest: boolean; warning?: string }

/**
 * Choix de la base : le serveur de test (NEXORA_TEST_SERVER=1) prend DATABASE_URL_TEST si elle est définie,
 * sinon garde DATABASE_URL et signale l'absence par un avertissement (sans valeur).
 */
export function selectDatabaseUrl(env: { DATABASE_URL?: string; DATABASE_URL_TEST?: string; NEXORA_TEST_SERVER?: string }): DbChoice {
  if (env.NEXORA_TEST_SERVER !== '1') return { url: env.DATABASE_URL, usingTest: false };
  if (env.DATABASE_URL_TEST) return { url: env.DATABASE_URL_TEST, usingTest: true };
  return {
    url: env.DATABASE_URL,
    usingTest: false,
    warning: 'Serveur de test : DATABASE_URL_TEST absente, la base de développement est utilisée.',
  };
}

/** Fournisseur STT : valeur explicite prioritaire ; sinon openai-compatible si le LLM l'est et que la clé existe ; sinon web-speech. */
export function resolveSttProvider(raw: string | undefined, llmProvider: string, hasApiKey: boolean): 'web-speech' | 'openai-compatible' | 'whisper' | 'mock' {
  if (raw === 'web-speech' || raw === 'openai-compatible' || raw === 'whisper' || raw === 'mock') return raw;
  return llmProvider === 'openai-compatible' && hasApiKey ? 'openai-compatible' : 'web-speech';
}

const rawEnv = envSchema.parse(process.env);
const parsedEnv = { ...rawEnv, STT_PROVIDER: resolveSttProvider(rawEnv.STT_PROVIDER, rawEnv.LLM_PROVIDER, Boolean(rawEnv.OPENAI_API_KEY)) };
const dbChoice = selectDatabaseUrl(parsedEnv);
if (dbChoice.warning) console.warn(dbChoice.warning);
/** true si le serveur utilise la base de test (DATABASE_URL_TEST). */
export const usingTestDatabase = dbChoice.usingTest;
export const config = { ...parsedEnv, DATABASE_URL: dbChoice.url };